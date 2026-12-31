import { Request, Response } from "express";
import { ObjectId } from "mongodb";
import { getCollection } from "../../config/db";
import { CategoryDoc, ListingDoc, NotificationDoc, UserDoc } from "../../types";
import { notFound } from "../../utils/errors";
import { buildUserIdQuery, toObjectId } from "../../utils/objectId";

export async function getMyProfile(req: Request, res: Response) {
  const usersCol = await getCollection<UserDoc>("users");
  const user = await usersCol.findOne(buildUserIdQuery(req.user!.id));
  if (!user) throw notFound("User profile not found");

  res.json({
    success: true,
    data: {
      id: String(user._id),
      name: user.name,
      email: user.email,
      profileImage: user.profileImage || user.image || "",
      phone: user.phone || "",
      address: user.address || "",
      role: user.role || "user",
      sellerStatus: user.sellerStatus || null,
      businessName: user.businessName || "",
      businessDescription: user.businessDescription || "",
      isBanned: Boolean(user.isBanned),
      wishlist: user.wishlist || [],
      createdAt: user.createdAt,
    },
  });
}

export async function updateMyProfile(req: Request, res: Response) {
  const usersCol = await getCollection<UserDoc>("users");
  const query = buildUserIdQuery(req.user!.id);
  const existing = await usersCol.findOne(query);
  if (!existing) throw notFound("User profile not found");

  const { name, profileImage, phone, address, businessName, businessDescription } = req.body;
  const updateFields: Record<string, unknown> = { updatedAt: new Date() };

  if (name !== undefined) updateFields.name = name;
  if (profileImage !== undefined) {
    updateFields.profileImage = profileImage;
    updateFields.image = profileImage;
  }
  if (phone !== undefined) updateFields.phone = phone;
  if (address !== undefined) updateFields.address = address;

  if (req.user!.role === "seller") {
    if (businessName !== undefined) updateFields.businessName = businessName;
    if (businessDescription !== undefined)
      updateFields.businessDescription = businessDescription;
  }

  await usersCol.updateOne(query, { $set: updateFields });
  const updated = await usersCol.findOne(query);

  res.json({
    success: true,
    message: "Profile updated successfully",
    data: {
      id: String(updated!._id),
      name: updated!.name,
      email: updated!.email,
      profileImage: updated!.profileImage || updated!.image || "",
      phone: updated!.phone || "",
      address: updated!.address || "",
      role: updated!.role,
      sellerStatus: updated!.sellerStatus || null,
      businessName: updated!.businessName || "",
      businessDescription: updated!.businessDescription || "",
    },
  });
}

export async function getMyWishlist(req: Request, res: Response) {
  const usersCol = await getCollection<UserDoc>("users");
  const user = await usersCol.findOne(buildUserIdQuery(req.user!.id));
  if (!user) throw notFound("User not found");

  const wishlistIds = (user.wishlist || []).filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
  if (wishlistIds.length === 0) {
    return res.json({ success: true, data: [] });
  }

  const listingsCol = await getCollection<ListingDoc>("listings");
  const listings = await listingsCol
    .aggregate([
      { $match: { _id: { $in: wishlistIds }, isDeleted: { $ne: true } } },
      {
        $lookup: {
          from: "categories",
          localField: "categoryId",
          foreignField: "_id",
          as: "category",
        },
      },
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
      { $sort: { createdAt: -1 } },
    ])
    .toArray();

  res.json({
    success: true,
    data: listings.map((l) => ({
      ...l,
      _id: String(l._id),
      categoryId: String(l.categoryId),
      categoryName: (l.category as CategoryDoc | undefined)?.name || "General",
    })),
  });
}

export async function toggleWishlist(req: Request, res: Response) {
  const listingId = String(req.params.listingId);
  const listingObjectId = toObjectId(listingId, "listing ID");

  const listingsCol = await getCollection<ListingDoc>("listings");
  const listing = await listingsCol.findOne({ _id: listingObjectId, isDeleted: { $ne: true } });
  if (!listing) throw notFound("Listing not found");

  const usersCol = await getCollection<UserDoc>("users");
  const query = buildUserIdQuery(req.user!.id);
  const user = await usersCol.findOne(query);
  if (!user) throw notFound("User not found");

  const currentWishlist = user.wishlist || [];
  const exists = currentWishlist.includes(listingId);

  if (exists) {
    await usersCol.updateOne(query, {
      $pull: { wishlist: listingId },
      $set: { updatedAt: new Date() },
    });
  } else {
    await usersCol.updateOne(query, {
      $addToSet: { wishlist: listingId },
      $set: { updatedAt: new Date() },
    });
  }

  res.json({
    success: true,
    saved: !exists,
    message: exists ? "Removed from wishlist" : "Saved to wishlist",
  });
}

export async function getMyNotifications(req: Request, res: Response) {
  const col = await getCollection<NotificationDoc>("notifications");
  const notifications = await col
    .find({ userId: req.user!.id })
    .sort({ createdAt: -1 })
    .limit(30)
    .toArray();

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  res.json({
    success: true,
    data: notifications.map((n) => ({ ...n, _id: String(n._id) })),
    unreadCount,
  });
}

export async function markNotificationRead(req: Request, res: Response) {
  const id = toObjectId(String(req.params.id), "notification ID");
  const col = await getCollection<NotificationDoc>("notifications");
  await col.updateOne({ _id: id, userId: req.user!.id }, { $set: { isRead: true } });
  res.json({ success: true });
}

export async function markAllNotificationsRead(req: Request, res: Response) {
  const col = await getCollection<NotificationDoc>("notifications");
  await col.updateMany({ userId: req.user!.id, isRead: false }, { $set: { isRead: true } });
  res.json({ success: true });
}
