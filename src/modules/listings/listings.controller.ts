import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { getCollection } from "../../config/db";
import {
  CategoryDoc,
  ListingDoc,
  OrderDoc,
  ReviewDoc,
  UserDoc,
} from "../../types";
import { badRequest, forbidden, notFound } from "../../utils/errors";
import { createNotification } from "../../utils/notifications";
import { buildUserIdQuery, toObjectId } from "../../utils/objectId";

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export async function getPublicListings(req: Request, res: Response) {
  const {
    search,
    category,
    categoryId,
    minPrice,
    maxPrice,
    condition,
    location,
    featured,
    sort = "newest",
    page = "1",
    limit = "12",
  } = req.query as Record<string, string | undefined>;

  const match: Record<string, unknown> = {
    status: { $in: ["active", "approved"] },
    isDeleted: { $ne: true },
  };

  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), "i");
    match.$or = [{ title: rx }, { description: rx }, { location: rx }];
  }

  if (categoryId && ObjectId.isValid(categoryId)) {
    match.categoryId = new ObjectId(categoryId);
  } else if (category && category.trim() && category !== "all") {
    if (ObjectId.isValid(category)) {
      match.categoryId = new ObjectId(category);
    } else {
      const catCol = await getCollection<CategoryDoc>("categories");
      const catDoc = await catCol.findOne({
        name: { $regex: `^${escapeRegex(category.trim())}$`, $options: "i" },
      });
      if (catDoc) {
        match.categoryId = catDoc._id;
      } else {
        return res.json({
          success: true,
          data: [],
          pagination: { total: 0, page: 1, limit: Number(limit) || 12, totalPages: 0 },
        });
      }
    }
  }

  const priceFilter: Record<string, number> = {};
  if (minPrice !== undefined && minPrice !== "" && !Number.isNaN(Number(minPrice))) {
    priceFilter.$gte = Number(minPrice);
  }
  if (maxPrice !== undefined && maxPrice !== "" && !Number.isNaN(Number(maxPrice))) {
    priceFilter.$lte = Number(maxPrice);
  }
  if (Object.keys(priceFilter).length > 0) {
    match.price = priceFilter;
  }

  if (
    condition &&
    ["new", "like-new", "used", "refurbished"].includes(condition)
  ) {
    match.condition = condition;
  }

  if (location && location.trim() && location !== "all") {
    match.location = { $regex: escapeRegex(location.trim()), $options: "i" };
  }

  if (featured === "true") {
    match.isFeatured = true;
  }

  const sortMap: Record<string, Record<string, 1 | -1>> = {
    newest: { isFeatured: -1, createdAt: -1 },
    price_asc: { price: 1, createdAt: -1 },
    price_desc: { price: -1, createdAt: -1 },
    popular: { views: -1, createdAt: -1 },
  };
  const sortStage = sortMap[sort] || sortMap.newest;

  const pageNum = Math.max(1, parseInt(page || "1", 10) || 1);
  const limitNum = Math.min(48, Math.max(1, parseInt(limit || "12", 10) || 12));
  const skip = (pageNum - 1) * limitNum;

  const listingsCol = await getCollection<ListingDoc>("listings");

  const [total, items] = await Promise.all([
    listingsCol.countDocuments(match),
    listingsCol
      .aggregate([
        { $match: match },
        { $sort: sortStage },
        { $skip: skip },
        { $limit: limitNum },
        {
          $lookup: {
            from: "categories",
            localField: "categoryId",
            foreignField: "_id",
            as: "category",
          },
        },
        { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
      ])
      .toArray(),
  ]);

  const usersCol = await getCollection<UserDoc>("users");
  const sellerIds = Array.from(new Set(items.map((item) => item.sellerId)));
  const sellersMap = new Map<string, UserDoc>();
  await Promise.all(
    sellerIds.map(async (sid) => {
      const seller = await usersCol.findOne(buildUserIdQuery(sid));
      if (seller) sellersMap.set(sid, seller);
    })
  );

  const formatted = items.map((item) => {
    const seller = sellersMap.get(item.sellerId);
    return {
      _id: String(item._id),
      title: item.title,
      description: item.description,
      images: item.images,
      price: item.price,
      categoryId: String(item.categoryId),
      categoryName: (item.category as CategoryDoc | undefined)?.name || "General",
      condition: item.condition,
      location: item.location,
      sellerId: item.sellerId,
      sellerName: seller?.businessName || seller?.name || "Verified Seller",
      sellerVerified: seller?.sellerStatus === "approved",
      status: item.status,
      isFeatured: Boolean(item.isFeatured),
      views: item.views || 0,
      createdAt: item.createdAt,
    };
  });

  res.json({
    success: true,
    data: formatted,
    pagination: {
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
    },
  });
}

export async function getListingLocations(_req: Request, res: Response) {
  const listingsCol = await getCollection<ListingDoc>("listings");
  const locations = await listingsCol.distinct("location", {
    status: { $in: ["active", "approved"] },
    isDeleted: { $ne: true },
  });
  res.json({
    success: true,
    data: locations.filter(Boolean).sort(),
  });
}

export async function getListingById(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "listing ID");
  const listingsCol = await getCollection<ListingDoc>("listings");
  const listing = await listingsCol.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!listing) throw notFound("Listing not found");

  const isPubliclyVisible =
    listing.status === "active" ||
    listing.status === "approved" ||
    listing.status === "sold";
  const isOwnerOrAdmin =
    req.user && (req.user.role === "admin" || req.user.id === listing.sellerId);

  if (!isPubliclyVisible && !isOwnerOrAdmin) {
    throw notFound("Listing not found");
  }

  if (listing.status === "active" || listing.status === "approved") {
    await listingsCol.updateOne({ _id: id }, { $inc: { views: 1 } });
  }

  const [catCol, usersCol, reviewsCol] = await Promise.all([
    getCollection<CategoryDoc>("categories"),
    getCollection<UserDoc>("users"),
    getCollection<ReviewDoc>("reviews"),
  ]);

  const [category, seller, sellerRatingStats, listingReviews] = await Promise.all([
    catCol.findOne({ _id: listing.categoryId }),
    usersCol.findOne(buildUserIdQuery(listing.sellerId)),
    reviewsCol
      .aggregate([
        { $match: { sellerId: listing.sellerId } },
        {
          $group: {
            _id: "$sellerId",
            avgRating: { $avg: "$rating" },
            reviewCount: { $sum: 1 },
          },
        },
      ])
      .toArray(),
    reviewsCol
      .find({ listingId: id })
      .sort({ createdAt: -1 })
      .limit(10)
      .toArray(),
  ]);

  const enrichedReviews = await Promise.all(
    listingReviews.map(async (r) => {
      const reviewer = await usersCol.findOne(buildUserIdQuery(r.reviewerId));
      return {
        _id: String(r._id),
        rating: r.rating,
        comment: r.comment,
        createdAt: r.createdAt,
        reviewerName: reviewer?.name || "Community Buyer",
        reviewerImage: reviewer?.profileImage || reviewer?.image || "",
      };
    })
  );

  const ratingSummary = sellerRatingStats[0] || { avgRating: 0, reviewCount: 0 };

  res.json({
    success: true,
    data: {
      ...listing,
      _id: String(listing._id),
      categoryId: String(listing.categoryId),
      categoryName: category?.name || "General",
      views: (listing.views || 0) + (isPubliclyVisible ? 1 : 0),
      seller: seller
        ? {
            id: String(seller._id),
            name: seller.name,
            businessName: seller.businessName || seller.name,
            businessDescription: seller.businessDescription || "",
            profileImage: seller.profileImage || seller.image || "",
            location: seller.address || listing.location,
            verified: seller.sellerStatus === "approved",
            avgRating: Number((ratingSummary.avgRating || 0).toFixed(1)),
            reviewCount: ratingSummary.reviewCount || 0,
            memberSince: seller.createdAt,
          }
        : null,
      reviews: enrichedReviews,
    },
  });
}

export async function getMySellerListings(req: Request, res: Response) {
  const listingsCol = await getCollection<ListingDoc>("listings");
  const items = await listingsCol
    .aggregate([
      { $match: { sellerId: req.user!.id, isDeleted: { $ne: true } } },
      { $sort: { createdAt: -1 } },
      {
        $lookup: {
          from: "categories",
          localField: "categoryId",
          foreignField: "_id",
          as: "category",
        },
      },
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
    ])
    .toArray();

  res.json({
    success: true,
    data: items.map((l) => ({
      ...l,
      _id: String(l._id),
      categoryId: String(l.categoryId),
      categoryName: (l.category as CategoryDoc | undefined)?.name || "General",
    })),
  });
}

export async function createListing(req: Request, res: Response) {
  const { title, description, images, price, categoryId, condition, location } =
    req.body;

  const catObjId = toObjectId(categoryId, "category ID");
  const catCol = await getCollection<CategoryDoc>("categories");
  const category = await catCol.findOne({ _id: catObjId, isActive: true });
  if (!category) throw badRequest("Selected category is invalid or inactive");

  const listingsCol = await getCollection<Omit<ListingDoc, "_id">>("listings");
  const now = new Date();

  const doc: Omit<ListingDoc, "_id"> = {
    title,
    description,
    images,
    price: Number(price),
    categoryId: catObjId,
    condition,
    location,
    sellerId: req.user!.id,
    status: "pending",
    isFeatured: false,
    views: 0,
    createdAt: now,
    updatedAt: now,
  };

  const result = await listingsCol.insertOne(doc);

  res.status(201).json({
    success: true,
    message: "Listing submitted and is pending admin approval",
    data: {
      ...doc,
      _id: String(result.insertedId),
      categoryId: String(catObjId),
    },
  });
}

export async function updateSellerListing(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "listing ID");
  const listingsCol = await getCollection<ListingDoc>("listings");
  const listing = await listingsCol.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!listing) throw notFound("Listing not found");

  if (listing.sellerId !== req.user!.id) {
    throw forbidden("You can only edit your own listings");
  }

  const ordersCol = await getCollection<OrderDoc>("orders");
  const activeOrdersCount = await ordersCol.countDocuments({
    listingId: id,
    status: { $in: ["confirmed", "shipped", "delivered"] },
  });

  if (activeOrdersCount > 0 && req.body.price !== undefined && Number(req.body.price) !== listing.price) {
    throw badRequest(
      "Cannot change price on a listing that already has confirmed or completed orders"
    );
  }

  const updateFields: Record<string, unknown> = { updatedAt: new Date() };
  const allowedKeys = ["title", "description", "images", "price", "condition", "location"];
  for (const key of allowedKeys) {
    if (req.body[key] !== undefined) {
      updateFields[key] = key === "price" ? Number(req.body[key]) : req.body[key];
    }
  }

  if (req.body.categoryId !== undefined) {
    const catObjId = toObjectId(req.body.categoryId, "category ID");
    const catCol = await getCollection<CategoryDoc>("categories");
    const category = await catCol.findOne({ _id: catObjId, isActive: true });
    if (!category) throw badRequest("Selected category is invalid or inactive");
    updateFields.categoryId = catObjId;
  }

  const priceDropped =
    typeof updateFields.price === "number" &&
    updateFields.price < listing.price &&
    (listing.status === "active" || listing.status === "approved");

  await listingsCol.updateOne({ _id: id }, { $set: updateFields });

  if (priceDropped) {
    const usersCol = await getCollection<UserDoc>("users");
    const interestedUsers = await usersCol
      .find({ wishlist: String(id) })
      .project({ _id: 1 })
      .toArray();
    await Promise.all(
      interestedUsers.map((u) =>
        createNotification({
          userId: String(u._id),
          title: "Price Drop Alert",
          message: `"${listing.title}" dropped from ৳${listing.price.toLocaleString()} to ৳${Number(
            updateFields.price
          ).toLocaleString()}!`,
          type: "wishlist",
          link: `/listings/${String(id)}`,
        })
      )
    );
  }

  const updated = await listingsCol.findOne({ _id: id });
  res.json({
    success: true,
    message: "Listing updated successfully",
    data: {
      ...updated,
      _id: String(updated!._id),
      categoryId: String(updated!.categoryId),
    },
  });
}

export async function deleteSellerListing(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "listing ID");
  const listingsCol = await getCollection<ListingDoc>("listings");
  const listing = await listingsCol.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!listing) throw notFound("Listing not found");

  if (listing.sellerId !== req.user!.id) {
    throw forbidden("You can only delete your own listings");
  }

  const ordersCol = await getCollection<OrderDoc>("orders");
  const existingOrderCount = await ordersCol.countDocuments({ listingId: id });

  if (existingOrderCount > 0) {
    // Preserve historical order/payment/review records by soft-deleting
    await listingsCol.updateOne(
      { _id: id },
      { $set: { isDeleted: true, updatedAt: new Date() } }
    );
  } else {
    await listingsCol.deleteOne({ _id: id });
  }

  res.json({
    success: true,
    message: "Listing deleted successfully",
  });
}

export async function adminListAllListings(req: Request, res: Response) {
  const { search, status, categoryId, sort = "newest" } = req.query as Record<
    string,
    string | undefined
  >;

  const match: Record<string, unknown> = { isDeleted: { $ne: true } };
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), "i");
    match.$or = [{ title: rx }, { location: rx }];
  }
  if (status && status !== "all") {
    match.status = status;
  }
  if (categoryId && ObjectId.isValid(categoryId)) {
    match.categoryId = new ObjectId(categoryId);
  }

  const sortMap: Record<string, Record<string, 1 | -1>> = {
    newest: { createdAt: -1 },
    price_asc: { price: 1 },
    price_desc: { price: -1 },
    popular: { views: -1 },
  };

  const listingsCol = await getCollection<ListingDoc>("listings");
  const items = await listingsCol
    .aggregate([
      { $match: match },
      { $sort: sortMap[sort] || sortMap.newest },
      {
        $lookup: {
          from: "categories",
          localField: "categoryId",
          foreignField: "_id",
          as: "category",
        },
      },
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
    ])
    .toArray();

  const usersCol = await getCollection<UserDoc>("users");
  const sellerIds = Array.from(new Set(items.map((i) => i.sellerId)));
  const sellersMap = new Map<string, UserDoc>();
  await Promise.all(
    sellerIds.map(async (sid) => {
      const seller = await usersCol.findOne(buildUserIdQuery(sid));
      if (seller) sellersMap.set(sid, seller);
    })
  );

  res.json({
    success: true,
    data: items.map((l) => {
      const seller = sellersMap.get(l.sellerId);
      return {
        ...l,
        _id: String(l._id),
        categoryId: String(l.categoryId),
        categoryName: (l.category as CategoryDoc | undefined)?.name || "General",
        sellerName: seller?.businessName || seller?.name || "Seller",
        sellerEmail: seller?.email || "",
      };
    }),
  });
}

export async function adminUpdateListingStatus(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "listing ID");
  const { status, isFeatured, rejectionReason } = req.body;

  const listingsCol = await getCollection<ListingDoc>("listings");
  const listing = await listingsCol.findOne({ _id: id, isDeleted: { $ne: true } });
  if (!listing) throw notFound("Listing not found");

  const updateFields: Record<string, unknown> = { updatedAt: new Date() };
  if (status !== undefined) {
    updateFields.status = status === "approved" ? "active" : status;
  }
  if (isFeatured !== undefined) {
    updateFields.isFeatured = isFeatured;
  }

  await listingsCol.updateOne({ _id: id }, { $set: updateFields });

  if (status === "active" || status === "approved") {
    await createNotification({
      userId: listing.sellerId,
      title: "Listing Approved",
      message: `Your listing "${listing.title}" is now live on the marketplace.`,
      type: "listing",
      link: `/listings/${String(id)}`,
    });
  } else if (status === "rejected") {
    await createNotification({
      userId: listing.sellerId,
      title: "Listing Rejected",
      message: rejectionReason
        ? `Your listing "${listing.title}" was rejected: ${rejectionReason}`
        : `Your listing "${listing.title}" did not pass moderation review.`,
      type: "listing",
      link: "/dashboard/seller/listings",
    });
  }

  res.json({
    success: true,
    message: "Listing updated successfully",
  });
}

export async function adminDeleteListing(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "listing ID");
  const listingsCol = await getCollection<ListingDoc>("listings");
  const listing = await listingsCol.findOne({ _id: id });
  if (!listing) throw notFound("Listing not found");

  const ordersCol = await getCollection<OrderDoc>("orders");
  const existingOrderCount = await ordersCol.countDocuments({ listingId: id });

  if (existingOrderCount > 0) {
    await listingsCol.updateOne(
      { _id: id },
      { $set: { isDeleted: true, updatedAt: new Date() } }
    );
  } else {
    await listingsCol.deleteOne({ _id: id });
  }

  await createNotification({
    userId: listing.sellerId,
    title: "Listing Removed",
    message: `Your listing "${listing.title}" was removed by an administrator.`,
    type: "listing",
    link: "/dashboard/seller/listings",
  });

  res.json({
    success: true,
    message: "Listing removed successfully",
  });
}
