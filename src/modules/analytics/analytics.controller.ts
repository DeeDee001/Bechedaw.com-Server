import { Request, Response } from "express";
import { getCollection } from "../../config/db";
import {
  ListingDoc,
  OrderDoc,
  ReviewDoc,
  SellerApplicationDoc,
  UserDoc,
} from "../../types";
import { buildUserIdQuery } from "../../utils/objectId";

export async function getUserAnalytics(req: Request, res: Response) {
  const userId = req.user!.id;
  const [ordersCol, reviewsCol, usersCol] = await Promise.all([
    getCollection<OrderDoc>("orders"),
    getCollection<ReviewDoc>("reviews"),
    getCollection<UserDoc>("users"),
  ]);

  const [orderSummaryAgg, monthlySpendingAgg, recentOrders, recentReviews, user] =
    await Promise.all([
      ordersCol
        .aggregate([
          { $match: { buyerId: userId } },
          {
            $group: {
              _id: null,
              totalOrders: { $sum: 1 },
              totalSpent: {
                $sum: {
                  $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
                },
              },
              deliveredOrders: {
                $sum: {
                  $cond: [{ $eq: ["$status", "delivered"] }, 1, 0],
                },
              },
            },
          },
        ])
        .toArray(),
      ordersCol
        .aggregate([
          { $match: { buyerId: userId, paymentStatus: "paid" } },
          {
            $group: {
              _id: {
                year: { $year: "$createdAt" },
                month: { $month: "$createdAt" },
              },
              amount: { $sum: "$amount" },
              orders: { $sum: 1 },
            },
          },
          { $sort: { "_id.year": 1, "_id.month": 1 } },
          {
            $project: {
              _id: 0,
              month: {
                $concat: [
                  { $toString: "$_id.year" },
                  "-",
                  {
                    $cond: [
                      { $lt: ["$_id.month", 10] },
                      { $concat: ["0", { $toString: "$_id.month" }] },
                      { $toString: "$_id.month" },
                    ],
                  },
                ],
              },
              amount: 1,
              orders: 1,
            },
          },
        ])
        .toArray(),
      ordersCol
        .aggregate([
          { $match: { buyerId: userId } },
          { $sort: { createdAt: -1 } },
          { $limit: 5 },
          {
            $lookup: {
              from: "listings",
              localField: "listingId",
              foreignField: "_id",
              as: "listing",
            },
          },
          { $unwind: { path: "$listing", preserveNullAndEmptyArrays: true } },
          {
            $project: {
              _id: { $toString: "$_id" },
              amount: 1,
              status: 1,
              paymentStatus: 1,
              createdAt: 1,
              listingTitle: "$listing.title",
              listingImage: { $arrayElemAt: ["$listing.images", 0] },
            },
          },
        ])
        .toArray(),
      reviewsCol
        .aggregate([
          { $match: { reviewerId: userId } },
          { $sort: { createdAt: -1 } },
          { $limit: 5 },
          {
            $lookup: {
              from: "listings",
              localField: "listingId",
              foreignField: "_id",
              as: "listing",
            },
          },
          { $unwind: { path: "$listing", preserveNullAndEmptyArrays: true } },
          {
            $project: {
              _id: { $toString: "$_id" },
              rating: 1,
              comment: 1,
              createdAt: 1,
              listingTitle: "$listing.title",
            },
          },
        ])
        .toArray(),
      usersCol.findOne(buildUserIdQuery(userId)),
    ]);

  const summary = orderSummaryAgg[0] || {
    totalOrders: 0,
    totalSpent: 0,
    deliveredOrders: 0,
  };

  res.json({
    success: true,
    data: {
      totalOrders: summary.totalOrders,
      totalSpent: summary.totalSpent,
      deliveredOrders: summary.deliveredOrders,
      wishlistCount: user?.wishlist?.length || 0,
      monthlySpending: monthlySpendingAgg,
      recentOrders,
      recentReviews,
    },
  });
}

export async function getSellerAnalytics(req: Request, res: Response) {
  const sellerId = req.user!.id;
  const [listingsCol, ordersCol] = await Promise.all([
    getCollection<ListingDoc>("listings"),
    getCollection<OrderDoc>("orders"),
  ]);

  const [listingStatusAgg, orderStatsAgg, monthlyRevenueAgg, recentOrders] =
    await Promise.all([
      listingsCol
        .aggregate([
          { $match: { sellerId, isDeleted: { $ne: true } } },
          {
            $group: {
              _id: "$status",
              count: { $sum: 1 },
              views: { $sum: "$views" },
            },
          },
        ])
        .toArray(),
      ordersCol
        .aggregate([
          { $match: { sellerId } },
          {
            $group: {
              _id: null,
              totalOrders: { $sum: 1 },
              totalRevenue: {
                $sum: {
                  $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
                },
              },
              pendingShipments: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $eq: ["$paymentStatus", "paid"] },
                        { $eq: ["$status", "confirmed"] },
                      ],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ])
        .toArray(),
      ordersCol
        .aggregate([
          { $match: { sellerId, paymentStatus: "paid" } },
          {
            $group: {
              _id: {
                year: { $year: "$createdAt" },
                month: { $month: "$createdAt" },
              },
              revenue: { $sum: "$amount" },
              orders: { $sum: 1 },
            },
          },
          { $sort: { "_id.year": 1, "_id.month": 1 } },
          {
            $project: {
              _id: 0,
              month: {
                $concat: [
                  { $toString: "$_id.year" },
                  "-",
                  {
                    $cond: [
                      { $lt: ["$_id.month", 10] },
                      { $concat: ["0", { $toString: "$_id.month" }] },
                      { $toString: "$_id.month" },
                    ],
                  },
                ],
              },
              revenue: 1,
              orders: 1,
            },
          },
        ])
        .toArray(),
      ordersCol
        .aggregate([
          { $match: { sellerId } },
          { $sort: { createdAt: -1 } },
          { $limit: 5 },
          {
            $lookup: {
              from: "listings",
              localField: "listingId",
              foreignField: "_id",
              as: "listing",
            },
          },
          { $unwind: { path: "$listing", preserveNullAndEmptyArrays: true } },
          {
            $project: {
              _id: { $toString: "$_id" },
              amount: 1,
              status: 1,
              paymentStatus: 1,
              buyerName: "$shippingAddress.fullName",
              createdAt: 1,
              listingTitle: "$listing.title",
            },
          },
        ])
        .toArray(),
    ]);

  const statusCounts = { active: 0, pending: 0, sold: 0, rejected: 0 };
  let totalViews = 0;
  for (const row of listingStatusAgg) {
    totalViews += row.views || 0;
    if (row._id === "active" || row._id === "approved") {
      statusCounts.active += row.count;
    } else if (row._id === "pending") {
      statusCounts.pending += row.count;
    } else if (row._id === "sold") {
      statusCounts.sold += row.count;
    } else if (row._id === "rejected") {
      statusCounts.rejected += row.count;
    }
  }

  const orderSummary = orderStatsAgg[0] || {
    totalOrders: 0,
    totalRevenue: 0,
    pendingShipments: 0,
  };

  res.json({
    success: true,
    data: {
      listings: {
        total:
          statusCounts.active +
          statusCounts.pending +
          statusCounts.sold +
          statusCounts.rejected,
        ...statusCounts,
        totalViews,
      },
      listingDistribution: [
        { name: "Active", value: statusCounts.active },
        { name: "Pending", value: statusCounts.pending },
        { name: "Sold", value: statusCounts.sold },
      ],
      totalOrders: orderSummary.totalOrders,
      totalRevenue: orderSummary.totalRevenue,
      pendingShipments: orderSummary.pendingShipments,
      monthlyRevenue: monthlyRevenueAgg,
      recentOrders,
    },
  });
}

export async function getAdminAnalytics(_req: Request, res: Response) {
  const [usersCol, listingsCol, ordersCol, appsCol] = await Promise.all([
    getCollection<UserDoc>("users"),
    getCollection<ListingDoc>("listings"),
    getCollection<OrderDoc>("orders"),
    getCollection<SellerApplicationDoc>("sellerApplications"),
  ]);

  const [
    userRoleAgg,
    listingStatusAgg,
    orderRevenueAgg,
    monthlyOrderTrends,
    monthlyListingTrends,
    popularCategories,
    sellerApplicationStats,
  ] = await Promise.all([
    usersCol
      .aggregate([
        {
          $group: {
            _id: { role: "$role", sellerStatus: "$sellerStatus" },
            count: { $sum: 1 },
          },
        },
      ])
      .toArray(),
    listingsCol
      .aggregate([
        { $match: { isDeleted: { $ne: true } } },
        {
          $group: {
            _id: "$status",
            count: { $sum: 1 },
          },
        },
      ])
      .toArray(),
    ordersCol
      .aggregate([
        {
          $group: {
            _id: null,
            totalOrders: { $sum: 1 },
            totalRevenue: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
              },
            },
          },
        },
      ])
      .toArray(),
    ordersCol
      .aggregate([
        {
          $group: {
            _id: {
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            orders: { $sum: 1 },
            revenue: {
              $sum: {
                $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$amount", 0],
              },
            },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
        {
          $project: {
            _id: 0,
            month: {
              $concat: [
                { $toString: "$_id.year" },
                "-",
                {
                  $cond: [
                    { $lt: ["$_id.month", 10] },
                    { $concat: ["0", { $toString: "$_id.month" }] },
                    { $toString: "$_id.month" },
                  ],
                },
              ],
            },
            orders: 1,
            revenue: 1,
          },
        },
      ])
      .toArray(),
    listingsCol
      .aggregate([
        { $match: { isDeleted: { $ne: true } } },
        {
          $group: {
            _id: {
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            listings: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
        {
          $project: {
            _id: 0,
            month: {
              $concat: [
                { $toString: "$_id.year" },
                "-",
                {
                  $cond: [
                    { $lt: ["$_id.month", 10] },
                    { $concat: ["0", { $toString: "$_id.month" }] },
                    { $toString: "$_id.month" },
                  ],
                },
              ],
            },
            listings: 1,
          },
        },
      ])
      .toArray(),
    listingsCol
      .aggregate([
        { $match: { isDeleted: { $ne: true } } },
        {
          $group: {
            _id: "$categoryId",
            count: { $sum: 1 },
          },
        },
        {
          $lookup: {
            from: "categories",
            localField: "_id",
            foreignField: "_id",
            as: "category",
          },
        },
        { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
        {
          $project: {
            _id: 0,
            name: { $ifNull: ["$category.name", "Uncategorized"] },
            count: 1,
          },
        },
        { $sort: { count: -1 } },
        { $limit: 8 },
      ])
      .toArray(),
    appsCol
      .aggregate([
        {
          $group: {
            _id: {
              status: "$status",
              year: { $year: "$createdAt" },
              month: { $month: "$createdAt" },
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { "_id.year": 1, "_id.month": 1 } },
      ])
      .toArray(),
  ]);

  let totalUsers = 0;
  let pendingSellers = 0;
  let approvedSellers = 0;
  let rejectedSellers = 0;

  for (const row of userRoleAgg) {
    totalUsers += row.count;
    if (row._id.role === "seller") {
      if (row._id.sellerStatus === "approved") approvedSellers += row.count;
      else if (row._id.sellerStatus === "rejected") rejectedSellers += row.count;
      else pendingSellers += row.count;
    }
  }

  const listingCounts = { active: 0, pending: 0, sold: 0, rejected: 0 };
  for (const row of listingStatusAgg) {
    if (row._id === "active" || row._id === "approved") {
      listingCounts.active += row.count;
    } else if (row._id === "pending") {
      listingCounts.pending += row.count;
    } else if (row._id === "sold") {
      listingCounts.sold += row.count;
    } else if (row._id === "rejected") {
      listingCounts.rejected += row.count;
    }
  }

  const orderTotals = orderRevenueAgg[0] || { totalOrders: 0, totalRevenue: 0 };

  // Merge monthly listing & order trends by month
  const trendMap = new Map<
    string,
    { month: string; orders: number; revenue: number; listings: number }
  >();
  for (const o of monthlyOrderTrends) {
    trendMap.set(o.month, {
      month: o.month,
      orders: o.orders,
      revenue: o.revenue,
      listings: 0,
    });
  }
  for (const l of monthlyListingTrends) {
    const existing = trendMap.get(l.month) || {
      month: l.month,
      orders: 0,
      revenue: 0,
      listings: 0,
    };
    existing.listings = l.listings;
    trendMap.set(l.month, existing);
  }

  const approvalTrendMap = new Map<
    string,
    { month: string; pending: number; approved: number; rejected: number }
  >();
  let pendingApplicationsCount = 0;
  for (const row of sellerApplicationStats) {
    const m = `${row._id.year}-${String(row._id.month).padStart(2, "0")}`;
    const entry = approvalTrendMap.get(m) || {
      month: m,
      pending: 0,
      approved: 0,
      rejected: 0,
    };
    if (row._id.status === "pending") {
      entry.pending += row.count;
      pendingApplicationsCount += row.count;
    } else if (row._id.status === "approved") {
      entry.approved += row.count;
    } else if (row._id.status === "rejected") {
      entry.rejected += row.count;
    }
    approvalTrendMap.set(m, entry);
  }

  res.json({
    success: true,
    data: {
      totalUsers,
      sellers: {
        total: pendingSellers + approvedSellers,
        pending: pendingSellers,
        approved: approvedSellers,
        rejected: rejectedSellers,
      },
      listings: {
        total:
          listingCounts.active +
          listingCounts.pending +
          listingCounts.sold +
          listingCounts.rejected,
        ...listingCounts,
      },
      listingDistribution: [
        { name: "Active", value: listingCounts.active },
        { name: "Pending", value: listingCounts.pending },
        { name: "Sold", value: listingCounts.sold },
      ],
      totalOrders: orderTotals.totalOrders,
      totalRevenue: orderTotals.totalRevenue,
      monthlyTrends: Array.from(trendMap.values()).sort((a, b) =>
        a.month.localeCompare(b.month)
      ),
      popularCategories,
      pendingApplicationsCount,
      sellerApprovalTrends: Array.from(approvalTrendMap.values()).sort((a, b) =>
        a.month.localeCompare(b.month)
      ),
    },
  });
}
