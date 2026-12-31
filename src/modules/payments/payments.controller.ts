import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import Stripe from "stripe";
import { getCollection } from "../../config/db";
import { env } from "../../config/env";
import { ListingDoc, OrderDoc, PaymentDoc, UserDoc } from "../../types";
import { badRequest, conflict, forbidden, notFound } from "../../utils/errors";
import { createNotification } from "../../utils/notifications";
import { buildUserIdQuery, toObjectId } from "../../utils/objectId";

function getStripeClient(): Stripe {
  if (!env.stripeSecretKey) {
    throw badRequest(
      "Stripe payment gateway is not configured yet. Please set STRIPE_SECRET_KEY in the server .env file."
    );
  }
  return new Stripe(env.stripeSecretKey);
}

export async function fulfillPaidOrder(
  orderObjId: ObjectId,
  session: Stripe.Checkout.Session
) {
  const ordersCol = await getCollection<OrderDoc>("orders");
  const paymentsCol = await getCollection<Omit<PaymentDoc, "_id">>("payments");
  const listingsCol = await getCollection<ListingDoc>("listings");

  const order = await ordersCol.findOne({ _id: orderObjId });
  if (!order) throw notFound("Order not found");

  const paymentIntentId =
    typeof session.payment_intent === "string"
      ? session.payment_intent
      : session.payment_intent?.id || session.id;

  // Idempotent guard: prevent duplicate payment records
  const existingPayment = await paymentsCol.findOne({
    $or: [{ orderId: orderObjId, status: "paid" }, { transactionId: paymentIntentId }],
  });

  if (existingPayment) {
    if (order.paymentStatus !== "paid") {
      await ordersCol.updateOne(
        { _id: orderObjId },
        { $set: { paymentStatus: "paid", status: "confirmed", updatedAt: new Date() } }
      );
    }
    return existingPayment;
  }

  const now = new Date();
  const paymentRecord: Omit<PaymentDoc, "_id"> = {
    orderId: orderObjId,
    transactionId: paymentIntentId,
    amount: order.amount,
    method: "stripe",
    status: "paid",
    gatewayResponse: {
      checkoutSessionId: session.id,
      paymentStatus: session.payment_status,
      currency: session.currency,
      customerEmail: session.customer_details?.email || null,
    },
    createdAt: now,
  };

  await paymentsCol.insertOne(paymentRecord);

  await Promise.all([
    ordersCol.updateOne(
      { _id: orderObjId },
      {
        $set: {
          paymentStatus: "paid",
          status: "confirmed",
          stripeSessionId: session.id,
          updatedAt: now,
        },
      }
    ),
    // Cancel any other pending unpaid orders for the same listing
    ordersCol.updateMany(
      {
        listingId: order.listingId,
        _id: { $ne: orderObjId },
        paymentStatus: "unpaid",
        status: "pending",
      },
      { $set: { status: "cancelled", updatedAt: now } }
    ),
    listingsCol.updateOne(
      { _id: order.listingId },
      { $set: { status: "sold", updatedAt: now } }
    ),
  ]);

  await Promise.all([
    createNotification({
      userId: order.buyerId,
      title: "Payment Successful",
      message: `Your payment of ৳${order.amount.toLocaleString()} for order #${String(
        orderObjId
      )
        .slice(-6)
        .toUpperCase()} is confirmed.`,
      type: "payment",
      link: `/dashboard/user/orders/${String(orderObjId)}`,
    }),
    createNotification({
      userId: order.sellerId,
      title: "New Paid Order Received",
      message: `You received a confirmed order #${String(orderObjId)
        .slice(-6)
        .toUpperCase()} for ৳${order.amount.toLocaleString()}.`,
      type: "order",
      link: `/dashboard/seller/sales`,
    }),
  ]);

  return paymentRecord;
}

export async function createCheckoutSession(req: Request, res: Response) {
  const { orderId } = req.body;
  const orderObjId = toObjectId(orderId, "order ID");

  const ordersCol = await getCollection<OrderDoc>("orders");
  const order = await ordersCol.findOne({ _id: orderObjId });
  if (!order) throw notFound("Order not found");

  if (order.buyerId !== req.user!.id) {
    throw forbidden("You can only pay for your own orders");
  }
  if (order.status === "cancelled" || order.status === "refunded") {
    throw badRequest(`Cannot pay for a ${order.status} order`);
  }
  if (order.paymentStatus === "paid") {
    throw conflict("This order has already been paid");
  }

  const paymentsCol = await getCollection<PaymentDoc>("payments");
  const alreadyPaid = await paymentsCol.findOne({
    orderId: orderObjId,
    status: "paid",
  });
  if (alreadyPaid) {
    throw conflict("Duplicate payment prevented: this order is already paid");
  }

  const listingsCol = await getCollection<ListingDoc>("listings");
  const listing = await listingsCol.findOne({
    _id: order.listingId,
    isDeleted: { $ne: true },
  });
  if (!listing) throw notFound("Listing not found");
  if (listing.status === "sold") {
    throw conflict("This item has already been sold to another buyer");
  }

  // Always trust database price, never client-supplied values
  const authoritativeAmount = Number(listing.price);
  if (authoritativeAmount !== order.amount) {
    await ordersCol.updateOne(
      { _id: orderObjId },
      { $set: { amount: authoritativeAmount, updatedAt: new Date() } }
    );
  }

  const stripe = getStripeClient();
  const origin = env.clientUrl.replace(/\/$/, "");

  const session = await stripe.checkout.sessions.create({
    payment_method_types: ["card"],
    customer_email: req.user!.email,
    line_items: [
      {
        price_data: {
          currency: "bdt",
          product_data: {
            name: listing.title,
            description: `Condition: ${listing.condition} | Location: ${listing.location}`,
            ...(listing.images?.[0]?.startsWith("http")
              ? { images: [listing.images[0]] }
              : {}),
          },
          unit_amount: Math.round(authoritativeAmount * 100),
        },
        quantity: 1,
      },
    ],
    mode: "payment",
    metadata: {
      orderId: String(orderObjId),
      listingId: String(listing._id),
      buyerId: order.buyerId,
      sellerId: order.sellerId,
    },
    success_url: `${origin}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/payment/cancel?order_id=${String(orderObjId)}`,
  });

  await ordersCol.updateOne(
    { _id: orderObjId },
    { $set: { stripeSessionId: session.id, updatedAt: new Date() } }
  );

  res.json({
    success: true,
    data: {
      sessionId: session.id,
      url: session.url,
      orderId: String(orderObjId),
    },
  });
}

export async function verifyStripeSession(req: Request, res: Response) {
  const sessionId =
    typeof req.query.session_id === "string" ? req.query.session_id.trim() : "";
  if (!sessionId) throw badRequest("session_id is required");

  const stripe = getStripeClient();
  const session = await stripe.checkout.sessions.retrieve(sessionId, {
    expand: ["payment_intent"],
  });

  const orderId = session.metadata?.orderId;
  if (!orderId || !ObjectId.isValid(orderId)) {
    throw badRequest("Missing order metadata on Stripe session");
  }

  const orderObjId = new ObjectId(orderId);
  const ordersCol = await getCollection<OrderDoc>("orders");
  const order = await ordersCol.findOne({ _id: orderObjId });
  if (!order) throw notFound("Order not found");

  if (order.buyerId !== req.user!.id && req.user!.role !== "admin") {
    throw forbidden("You do not have permission to verify this payment");
  }

  if (session.payment_status !== "paid") {
    return res.json({
      success: false,
      status: session.payment_status,
      message: "Payment has not completed yet",
      orderId,
    });
  }

  const payment = await fulfillPaidOrder(orderObjId, session);

  res.json({
    success: true,
    status: "paid",
    message: "Payment verified and order confirmed",
    data: {
      orderId,
      transactionId: payment.transactionId,
      amount: payment.amount,
      method: payment.method,
      status: payment.status,
      createdAt: payment.createdAt,
    },
  });
}

export async function handleStripeWebhook(req: Request, res: Response) {
  if (!env.stripeSecretKey || !env.stripeWebhookSecret) {
    return res.status(400).send("Stripe webhook not configured");
  }

  const signature = req.headers["stripe-signature"];
  if (!signature || typeof signature !== "string") {
    return res.status(400).send("Missing stripe-signature header");
  }

  const stripe = getStripeClient();
  let event: Stripe.Event;

  try {
    event = stripe.webhooks.constructEvent(
      req.body,
      signature,
      env.stripeWebhookSecret
    );
  } catch (err) {
    console.error("Stripe webhook signature verification failed:", err);
    return res.status(400).send("Webhook signature verification failed");
  }

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const orderId = session.metadata?.orderId;
    if (orderId && ObjectId.isValid(orderId) && session.payment_status === "paid") {
      await fulfillPaidOrder(new ObjectId(orderId), session);
    }
  }

  res.json({ received: true });
}

export async function getMyPaymentHistory(req: Request, res: Response) {
  const scope = req.query.scope === "sales" ? "sales" : "purchases";
  const ordersCol = await getCollection<OrderDoc>("orders");

  const orderMatch =
    scope === "sales" && req.user!.role === "seller"
      ? { sellerId: req.user!.id }
      : { buyerId: req.user!.id };

  const myOrders = await ordersCol.find(orderMatch).toArray();
  const orderIds = myOrders.map((o) => o._id);

  if (orderIds.length === 0) {
    return res.json({ success: true, data: [] });
  }

  const paymentsCol = await getCollection<PaymentDoc>("payments");
  const payments = await paymentsCol
    .find({ orderId: { $in: orderIds } })
    .sort({ createdAt: -1 })
    .toArray();

  const orderMap = new Map(myOrders.map((o) => [String(o._id), o]));
  const listingsCol = await getCollection<ListingDoc>("listings");

  const enriched = await Promise.all(
    payments.map(async (p) => {
      const order = orderMap.get(String(p.orderId));
      const listing = order
        ? await listingsCol.findOne({ _id: order.listingId })
        : null;
      return {
        ...p,
        _id: String(p._id),
        orderId: String(p.orderId),
        listingTitle: listing?.title || "Marketplace Item",
      };
    })
  );

  res.json({ success: true, data: enriched });
}

export async function adminListAllTransactions(req: Request, res: Response) {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const match: Record<string, unknown> = {};
  if (status && status !== "all") match.status = status;

  const paymentsCol = await getCollection<PaymentDoc>("payments");
  const payments = await paymentsCol.find(match).sort({ createdAt: -1 }).toArray();

  const [ordersCol, usersCol, listingsCol] = await Promise.all([
    getCollection<OrderDoc>("orders"),
    getCollection<UserDoc>("users"),
    getCollection<ListingDoc>("listings"),
  ]);

  const data = await Promise.all(
    payments.map(async (p) => {
      const order = await ordersCol.findOne({ _id: p.orderId });
      const [buyer, seller, listing] = order
        ? await Promise.all([
            usersCol.findOne(buildUserIdQuery(order.buyerId)),
            usersCol.findOne(buildUserIdQuery(order.sellerId)),
            listingsCol.findOne({ _id: order.listingId }),
          ])
        : [null, null, null];

      return {
        ...p,
        _id: String(p._id),
        orderId: String(p.orderId),
        buyerName: buyer?.name || "Buyer",
        buyerEmail: buyer?.email || "",
        sellerName: seller?.businessName || seller?.name || "Seller",
        listingTitle: listing?.title || "Item",
      };
    })
  );

  const totalRevenue = payments
    .filter((p) => p.status === "paid")
    .reduce((acc, p) => acc + p.amount, 0);

  res.json({
    success: true,
    data,
    summary: {
      totalTransactions: payments.length,
      totalRevenue,
    },
  });
}
