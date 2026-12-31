import { Request, Response } from "express";
import { getCollection } from "../../config/db";
import { ListingDoc, OrderDoc, UserDoc } from "../../types";
import { badRequest, notFound } from "../../utils/errors";
import { createNotification } from "../../utils/notifications";
import { buildUserIdQuery } from "../../utils/objectId";

export async function adminListUsers(req: Request, res: Response) {
  const { search, role } = req.query as Record<string, string | undefined>;
  const match: Record<string, unknown> = {};

  if (role && ["user", "seller", "admin"].includes(role)) {
    match.role = role;
  }
  if (search && search.trim()) {
    const rx = new RegExp(
      search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
      "i"
    );
    match.$or = [{ name: rx }, { email: rx }, { businessName: rx }];
  }

  const usersCol = await getCollection<UserDoc>("users");
  const users = await usersCol.find(match).sort({ createdAt: -1 }).toArray();

  const ordersCol = await getCollection<OrderDoc>("orders");
  const data = await Promise.all(
    users.map(async (u) => {
      const uid = String(u._id);
      const ordersCount = await ordersCol.countDocuments({ buyerId: uid });
      return {
        id: uid,
        name: u.name,
        email: u.email,
        profileImage: u.profileImage || u.image || "",
        phone: u.phone || "",
        address: u.address || "",
        role: u.role || "user",
        sellerStatus: u.sellerStatus || null,
        businessName: u.businessName || "",
        isBanned: Boolean(u.isBanned),
        ordersCount,
        createdAt: u.createdAt,
      };
    })
  );

  res.json({ success: true, data });
}

export async function adminGetUserDetails(req: Request, res: Response) {
  const uid = String(req.params.id);
  const usersCol = await getCollection<UserDoc>("users");
  const user = await usersCol.findOne(buildUserIdQuery(uid));
  if (!user) throw notFound("User not found");

  const [ordersCol, listingsCol] = await Promise.all([
    getCollection<OrderDoc>("orders"),
    getCollection<ListingDoc>("listings"),
  ]);

  const [orders, listings, sales] = await Promise.all([
    ordersCol.find({ buyerId: String(user._id) }).sort({ createdAt: -1 }).toArray(),
    listingsCol
      .find({ sellerId: String(user._id), isDeleted: { $ne: true } })
      .sort({ createdAt: -1 })
      .toArray(),
    ordersCol.find({ sellerId: String(user._id) }).sort({ createdAt: -1 }).toArray(),
  ]);

  res.json({
    success: true,
    data: {
      user: {
        id: String(user._id),
        name: user.name,
        email: user.email,
        profileImage: user.profileImage || user.image || "",
        phone: user.phone || "",
        address: user.address || "",
        role: user.role,
        sellerStatus: user.sellerStatus || null,
        businessName: user.businessName || "",
        businessDescription: user.businessDescription || "",
        isBanned: Boolean(user.isBanned),
        createdAt: user.createdAt,
      },
      orders: orders.map((o) => ({
        ...o,
        _id: String(o._id),
        listingId: String(o.listingId),
      })),
      listings: listings.map((l) => ({
        ...l,
        _id: String(l._id),
        categoryId: String(l.categoryId),
      })),
      sales: sales.map((s) => ({
        ...s,
        _id: String(s._id),
        listingId: String(s.listingId),
      })),
    },
  });
}

export async function adminToggleBanUser(req: Request, res: Response) {
  const uid = String(req.params.id);
  if (uid === req.user!.id) {
    throw badRequest("You cannot ban your own admin account");
  }

  const usersCol = await getCollection<UserDoc>("users");
  const user = await usersCol.findOne(buildUserIdQuery(uid));
  if (!user) throw notFound("User not found");
  if (user.role === "admin") {
    throw badRequest("Admin accounts cannot be banned");
  }

  const nextBanned =
    typeof req.body?.isBanned === "boolean" ? req.body.isBanned : !user.isBanned;

  await usersCol.updateOne(buildUserIdQuery(uid), {
    $set: { isBanned: nextBanned, updatedAt: new Date() },
  });

  res.json({
    success: true,
    isBanned: nextBanned,
    message: nextBanned ? "User has been banned" : "User has been unbanned",
  });
}

export async function adminPromoteToSeller(req: Request, res: Response) {
  const uid = String(req.params.id);
  const usersCol = await getCollection<UserDoc>("users");
  const user = await usersCol.findOne(buildUserIdQuery(uid));
  if (!user) throw notFound("User not found");
  if (user.role === "admin") {
    throw badRequest("Cannot change role of an admin account");
  }

  await usersCol.updateOne(buildUserIdQuery(uid), {
    $set: {
      role: "seller",
      sellerStatus: "approved",
      businessName: user.businessName || `${user.name}'s Store`,
      updatedAt: new Date(),
    },
  });

  await createNotification({
    userId: String(user._id),
    title: "Promoted to Verified Seller",
    message: "An administrator promoted your account to an approved Seller.",
    type: "seller",
    link: "/dashboard/seller",
  });

  res.json({
    success: true,
    message: "User promoted to approved seller",
  });
}

export async function adminListSellers(req: Request, res: Response) {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const match: Record<string, unknown> = { role: "seller" };
  if (status && ["pending", "approved", "rejected"].includes(status)) {
    match.sellerStatus = status;
  }

  const usersCol = await getCollection<UserDoc>("users");
  const sellers = await usersCol.find(match).sort({ createdAt: -1 }).toArray();

  const [listingsCol, ordersCol] = await Promise.all([
    getCollection<ListingDoc>("listings"),
    getCollection<OrderDoc>("orders"),
  ]);

  const data = await Promise.all(
    sellers.map(async (s) => {
      const sid = String(s._id);
      const [listingsCount, salesAgg] = await Promise.all([
        listingsCol.countDocuments({ sellerId: sid, isDeleted: { $ne: true } }),
        ordersCol
          .aggregate([
            { $match: { sellerId: sid, paymentStatus: "paid" } },
            {
              $group: {
                _id: null,
                salesCount: { $sum: 1 },
                totalRevenue: { $sum: "$amount" },
              },
            },
          ])
          .toArray(),
      ]);

      return {
        id: sid,
        name: s.name,
        email: s.email,
        profileImage: s.profileImage || s.image || "",
        phone: s.phone || "",
        businessName: s.businessName || s.name,
        businessDescription: s.businessDescription || "",
        sellerStatus: s.sellerStatus || "pending",
        isBanned: Boolean(s.isBanned),
        listingsCount,
        salesCount: salesAgg[0]?.salesCount || 0,
        totalRevenue: salesAgg[0]?.totalRevenue || 0,
        createdAt: s.createdAt,
      };
    })
  );

  res.json({ success: true, data });
}
