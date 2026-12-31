import { Request, Response } from "express";
import { getCollection } from "../../config/db";
import { ListingDoc, OrderDoc, ReviewDoc, UserDoc } from "../../types";
import { badRequest, conflict, forbidden, notFound } from "../../utils/errors";
import { createNotification } from "../../utils/notifications";
import { buildUserIdQuery, toObjectId } from "../../utils/objectId";

export async function createReview(req: Request, res: Response) {
  const { orderId, rating, comment } = req.body;
  const orderObjId = toObjectId(orderId, "order ID");

  const ordersCol = await getCollection<OrderDoc>("orders");
  const order = await ordersCol.findOne({ _id: orderObjId });
  if (!order) throw notFound("Order not found");

  if (order.buyerId !== req.user!.id) {
    throw forbidden("You can only review orders you placed");
  }
  if (order.status !== "delivered") {
    throw badRequest("Reviews can only be submitted after the order is delivered");
  }

  const reviewsCol = await getCollection<Omit<ReviewDoc, "_id">>("reviews");
  const existing = await reviewsCol.findOne({ orderId: orderObjId });
  if (existing) {
    throw conflict("You have already reviewed this order");
  }

  const now = new Date();
  const doc: Omit<ReviewDoc, "_id"> = {
    orderId: orderObjId,
    reviewerId: req.user!.id,
    sellerId: order.sellerId,
    listingId: order.listingId,
    rating: Number(rating),
    comment,
    createdAt: now,
  };

  const result = await reviewsCol.insertOne(doc);

  await createNotification({
    userId: order.sellerId,
    title: "New Buyer Review",
    message: `You received a ${rating}-star review from ${req.user!.name}.`,
    type: "order",
    link: `/listings/${String(order.listingId)}`,
  });

  res.status(201).json({
    success: true,
    message: "Review submitted successfully",
    data: {
      ...doc,
      _id: String(result.insertedId),
      orderId: String(orderObjId),
      listingId: String(order.listingId),
    },
  });
}

export async function getPublicTestimonials(_req: Request, res: Response) {
  const reviewsCol = await getCollection<ReviewDoc>("reviews");
  const reviews = await reviewsCol
    .find({ rating: { $gte: 4 } })
    .sort({ createdAt: -1 })
    .limit(6)
    .toArray();

  const [usersCol, listingsCol] = await Promise.all([
    getCollection<UserDoc>("users"),
    getCollection<ListingDoc>("listings"),
  ]);

  const data = await Promise.all(
    reviews.map(async (r) => {
      const [reviewer, seller, listing] = await Promise.all([
        usersCol.findOne(buildUserIdQuery(r.reviewerId)),
        usersCol.findOne(buildUserIdQuery(r.sellerId)),
        listingsCol.findOne({ _id: r.listingId }),
      ]);
      return {
        _id: String(r._id),
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt,
        reviewerName: reviewer?.name || "Verified Buyer",
        reviewerImage: reviewer?.profileImage || reviewer?.image || "",
        reviewerLocation: reviewer?.address || "Bangladesh",
        sellerName: seller?.businessName || seller?.name || "Verified Seller",
        listingTitle: listing?.title || "Pre-owned Purchase",
      };
    })
  );

  res.json({ success: true, data });
}

export async function getMyReviews(req: Request, res: Response) {
  const reviewsCol = await getCollection<ReviewDoc>("reviews");
  const reviews = await reviewsCol
    .find({ reviewerId: req.user!.id })
    .sort({ createdAt: -1 })
    .toArray();

  const [listingsCol, usersCol] = await Promise.all([
    getCollection<ListingDoc>("listings"),
    getCollection<UserDoc>("users"),
  ]);

  const data = await Promise.all(
    reviews.map(async (r) => {
      const [listing, seller] = await Promise.all([
        listingsCol.findOne({ _id: r.listingId }),
        usersCol.findOne(buildUserIdQuery(r.sellerId)),
      ]);
      return {
        ...r,
        _id: String(r._id),
        orderId: String(r.orderId),
        listingId: String(r.listingId),
        listingTitle: listing?.title || "Listing",
        listingImage: listing?.images?.[0] || "",
        sellerName: seller?.businessName || seller?.name || "Seller",
      };
    })
  );

  res.json({ success: true, data });
}

export async function adminListAllReviews(_req: Request, res: Response) {
  const reviewsCol = await getCollection<ReviewDoc>("reviews");
  const reviews = await reviewsCol.find({}).sort({ createdAt: -1 }).toArray();

  const [usersCol, listingsCol] = await Promise.all([
    getCollection<UserDoc>("users"),
    getCollection<ListingDoc>("listings"),
  ]);

  const data = await Promise.all(
    reviews.map(async (r) => {
      const [reviewer, seller, listing] = await Promise.all([
        usersCol.findOne(buildUserIdQuery(r.reviewerId)),
        usersCol.findOne(buildUserIdQuery(r.sellerId)),
        listingsCol.findOne({ _id: r.listingId }),
      ]);
      return {
        ...r,
        _id: String(r._id),
        orderId: String(r.orderId),
        listingId: String(r.listingId),
        reviewerName: reviewer?.name || "Buyer",
        reviewerEmail: reviewer?.email || "",
        sellerName: seller?.businessName || seller?.name || "Seller",
        listingTitle: listing?.title || "Listing",
      };
    })
  );

  res.json({ success: true, data });
}

export async function adminDeleteReview(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "review ID");
  const reviewsCol = await getCollection<ReviewDoc>("reviews");
  const deleted = await reviewsCol.deleteOne({ _id: id });
  if (deleted.deletedCount === 0) throw notFound("Review not found");

  res.json({ success: true, message: "Review removed successfully" });
}
