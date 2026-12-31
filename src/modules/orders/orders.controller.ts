import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { getCollection } from "../../config/db";
import { env } from "../../config/env";
import {
  ListingDoc,
  OrderDoc,
  PaymentDoc,
  ReviewDoc,
  UserDoc,
} from "../../types";
import { badRequest, conflict, forbidden, notFound } from "../../utils/errors";
import { createNotification } from "../../utils/notifications";
import { buildUserIdQuery, toObjectId } from "../../utils/objectId";
import Stripe from "stripe";

async function enrichOrders(orders: OrderDoc[]) {
  if (orders.length === 0) return [];
  const [listingsCol, usersCol, paymentsCol, reviewsCol] = await Promise.all([
    getCollection<ListingDoc>("listings"),
    getCollection<UserDoc>("users"),
    getCollection<PaymentDoc>("payments"),
    getCollection<ReviewDoc>("reviews"),
  ]);

  return Promise.all(
    orders.map(async (order) => {
      const [listing, buyer, seller, payment, review] = await Promise.all([
        listingsCol.findOne({ _id: order.listingId }),
        usersCol.findOne(buildUserIdQuery(order.buyerId)),
        usersCol.findOne(buildUserIdQuery(order.sellerId)),
        paymentsCol.findOne({ orderId: order._id, status: "paid" }),
        reviewsCol.findOne({ orderId: order._id }),
      ]);

      return {
        ...order,
        _id: String(order._id),
        listingId: String(order.listingId),
        listing: listing
          ? {
              _id: String(listing._id),
              title: listing.title,
              images: listing.images,
              price: listing.price,
              condition: listing.condition,
              location: listing.location,
            }
          : null,
        buyer: buyer
          ? {
              id: String(buyer._id),
              name: buyer.name,
              email: buyer.email,
              phone: buyer.phone || order.shippingAddress?.phone || "",
            }
          : null,
        seller: seller
          ? {
              id: String(seller._id),
              name: seller.name,
              businessName: seller.businessName || seller.name,
              email: seller.email,
              phone: seller.phone || "",
            }
          : null,
        payment: payment
          ? {
              _id: String(payment._id),
              transactionId: payment.transactionId,
              amount: payment.amount,
              method: payment.method,
              status: payment.status,
              createdAt: payment.createdAt,
            }
          : null,
        hasReview: Boolean(review),
        review: review ? { ...review, _id: String(review._id), orderId: String(review.orderId), listingId: String(review.listingId) } : null,
      };
    })
  );
}

export async function createOrder(req: Request, res: Response) {
  const { listingId, shippingAddress } = req.body;
  const listingObjId = toObjectId(listingId, "listing ID");

  const listingsCol = await getCollection<ListingDoc>("listings");
  const listing = await listingsCol.findOne({
    _id: listingObjId,
    isDeleted: { $ne: true },
  });

  if (!listing) throw notFound("Listing not found");
  if (listing.status === "sold") {
    throw conflict("This item has already been sold");
  }
  if (listing.status !== "active" && listing.status !== "approved") {
    throw badRequest("This listing is not currently available for purchase");
  }
  if (listing.sellerId === req.user!.id) {
    throw badRequest("You cannot purchase your own listing");
  }

  const ordersCol = await getCollection<Omit<OrderDoc, "_id">>("orders");

  // Check if already paid by anyone
  const paidOrder = await ordersCol.findOne({
    listingId: listingObjId,
    paymentStatus: "paid",
  });
  if (paidOrder) {
    throw conflict("This listing already has a paid order");
  }

  const now = new Date();
  const orderDoc: Omit<OrderDoc, "_id"> = {
    buyerId: req.user!.id,
    sellerId: listing.sellerId,
    listingId: listingObjId,
    amount: Number(listing.price), // Strictly use authoritative DB price
    status: "pending",
    paymentStatus: "unpaid",
    shippingAddress,
    createdAt: now,
    updatedAt: now,
  };

  const result = await ordersCol.insertOne(orderDoc);
  res.status(201).json({
    success: true,
    message: "Order created. Proceed to payment.",
    data: {
      ...orderDoc,
      _id: String(result.insertedId),
      listingId: String(listingObjId),
    },
  });
}

export async function getBuyerOrders(req: Request, res: Response) {
  const ordersCol = await getCollection<OrderDoc>("orders");
  const orders = await ordersCol
    .find({ buyerId: req.user!.id })
    .sort({ createdAt: -1 })
    .toArray();

  const data = await enrichOrders(orders);
  res.json({ success: true, data });
}

export async function getSellerOrders(req: Request, res: Response) {
  const ordersCol = await getCollection<OrderDoc>("orders");
  const orders = await ordersCol
    .find({ sellerId: req.user!.id })
    .sort({ createdAt: -1 })
    .toArray();

  const data = await enrichOrders(orders);
  res.json({ success: true, data });
}

export async function getOrderById(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "order ID");
  const ordersCol = await getCollection<OrderDoc>("orders");
  const order = await ordersCol.findOne({ _id: id });
  if (!order) throw notFound("Order not found");

  const isOwner =
    order.buyerId === req.user!.id ||
    order.sellerId === req.user!.id ||
    req.user!.role === "admin";

  if (!isOwner) {
    throw forbidden("You do not have permission to view this order");
  }

  const [enriched] = await enrichOrders([order]);
  res.json({ success: true, data: enriched });
}

export async function shipOrder(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "order ID");
  const ordersCol = await getCollection<OrderDoc>("orders");
  const order = await ordersCol.findOne({ _id: id });
  if (!order) throw notFound("Order not found");

  if (order.sellerId !== req.user!.id) {
    throw forbidden("Only the seller of this order can mark it as shipped");
  }
  if (order.paymentStatus !== "paid") {
    throw badRequest("Cannot ship an unpaid order");
  }
  if (order.status !== "confirmed") {
    throw badRequest(`Order cannot be marked shipped from "${order.status}" status`);
  }

  await ordersCol.updateOne(
    { _id: id },
    { $set: { status: "shipped", updatedAt: new Date() } }
  );

  await createNotification({
    userId: order.buyerId,
    title: "Order Shipped",
    message: `Your order #${String(id).slice(-6).toUpperCase()} has been shipped by the seller.`,
    type: "order",
    link: `/dashboard/user/orders/${String(id)}`,
  });

  res.json({ success: true, message: "Order marked as shipped" });
}

export async function deliverOrder(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "order ID");
  const ordersCol = await getCollection<OrderDoc>("orders");
  const order = await ordersCol.findOne({ _id: id });
  if (!order) throw notFound("Order not found");

  const isBuyer = order.buyerId === req.user!.id;
  const isSeller = order.sellerId === req.user!.id;
  if (!isBuyer && !isSeller) {
    throw forbidden("You cannot update delivery status for this order");
  }

  if (order.paymentStatus !== "paid") {
    throw badRequest("Cannot deliver an unpaid order");
  }
  if (order.status !== "shipped" && !(isSeller && order.status === "confirmed")) {
    throw badRequest(`Order cannot be marked delivered from "${order.status}" status`);
  }

  await ordersCol.updateOne(
    { _id: id },
    { $set: { status: "delivered", updatedAt: new Date() } }
  );

  await createNotification({
    userId: isBuyer ? order.sellerId : order.buyerId,
    title: "Order Delivered",
    message: `Order #${String(id).slice(-6).toUpperCase()} has been marked as delivered.`,
    type: "order",
    link: isBuyer
      ? `/dashboard/seller/sales`
      : `/dashboard/user/orders/${String(id)}`,
  });

  res.json({ success: true, message: "Order marked as delivered" });
}

export async function cancelOrder(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "order ID");
  const ordersCol = await getCollection<OrderDoc>("orders");
  const order = await ordersCol.findOne({ _id: id });
  if (!order) throw notFound("Order not found");

  if (order.buyerId !== req.user!.id && req.user!.role !== "admin") {
    throw forbidden("You cannot cancel this order");
  }
  if (order.paymentStatus === "paid") {
    throw badRequest("Paid orders must be refunded by an administrator");
  }
  if (order.status !== "pending") {
    throw badRequest("Only pending orders can be cancelled");
  }

  await ordersCol.updateOne(
    { _id: id },
    { $set: { status: "cancelled", updatedAt: new Date() } }
  );

  res.json({ success: true, message: "Order cancelled" });
}

export async function adminListAllOrders(req: Request, res: Response) {
  const { search, status, paymentStatus, from, to } = req.query as Record<
    string,
    string | undefined
  >;

  const match: Record<string, unknown> = {};
  if (status && status !== "all") match.status = status;
  if (paymentStatus && paymentStatus !== "all") match.paymentStatus = paymentStatus;

  if (from || to) {
    const dateFilter: Record<string, Date> = {};
    if (from) dateFilter.$gte = new Date(from);
    if (to) {
      const toDate = new Date(to);
      toDate.setHours(23, 59, 59, 999);
      dateFilter.$lte = toDate;
    }
    match.createdAt = dateFilter;
  }

  if (search && search.trim()) {
    const q = search.trim();
    const usersCol = await getCollection<UserDoc>("users");
    const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    const matchingUsers = await usersCol
      .find({ $or: [{ name: rx }, { email: rx }] })
      .project({ _id: 1 })
      .toArray();
    const userIds = matchingUsers.map((u) => String(u._id));

    const orClauses: Record<string, unknown>[] = [
      { buyerId: { $in: userIds } },
      { sellerId: { $in: userIds } },
      { "shippingAddress.fullName": rx },
    ];
    if (ObjectId.isValid(q)) {
      orClauses.push({ _id: new ObjectId(q) });
    }
    match.$or = orClauses;
  }

  const ordersCol = await getCollection<OrderDoc>("orders");
  const orders = await ordersCol.find(match).sort({ createdAt: -1 }).toArray();
  const enriched = await enrichOrders(orders);

  res.json({ success: true, data: enriched });
}

export async function adminRefundOrder(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "order ID");
  const ordersCol = await getCollection<OrderDoc>("orders");
  const order = await ordersCol.findOne({ _id: id });
  if (!order) throw notFound("Order not found");

  if (order.paymentStatus !== "paid") {
    throw badRequest("Only paid orders can be refunded");
  }
  if (order.status === "refunded") {
    throw conflict("Order has already been refunded");
  }

  const paymentsCol = await getCollection<PaymentDoc>("payments");
  const payment = await paymentsCol.findOne({ orderId: id, status: "paid" });

  if (payment && env.stripeSecretKey && payment.transactionId.startsWith("pi_")) {
    try {
      const stripe = new Stripe(env.stripeSecretKey);
      await stripe.refunds.create({ payment_intent: payment.transactionId });
    } catch (err) {
      console.error("Stripe refund call failed:", err);
      throw badRequest(
        err instanceof Error ? err.message : "Failed to process Stripe refund"
      );
    }
  }

  const now = new Date();
  await Promise.all([
    ordersCol.updateOne(
      { _id: id },
      { $set: { status: "refunded", paymentStatus: "refunded", updatedAt: now } }
    ),
    paymentsCol.updateMany(
      { orderId: id, status: "paid" },
      { $set: { status: "refunded" } }
    ),
    getCollection<ListingDoc>("listings").then((col) =>
      col.updateOne(
        { _id: order.listingId, status: "sold" },
        { $set: { status: "active", updatedAt: now } }
      )
    ),
  ]);

  await Promise.all([
    createNotification({
      userId: order.buyerId,
      title: "Order Refunded",
      message: `Your order #${String(id).slice(-6).toUpperCase()} (৳${order.amount.toLocaleString()}) has been refunded.`,
      type: "payment",
      link: `/dashboard/user/orders/${String(id)}`,
    }),
    createNotification({
      userId: order.sellerId,
      title: "Order Refunded by Admin",
      message: `Order #${String(id).slice(-6).toUpperCase()} has been refunded to the buyer.`,
      type: "order",
      link: `/dashboard/seller/sales`,
    }),
  ]);

  res.json({ success: true, message: "Order refunded successfully" });
}
