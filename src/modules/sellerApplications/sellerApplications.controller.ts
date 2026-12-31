import { Request, Response } from "express";
import { getCollection } from "../../config/db";
import { SellerApplicationDoc, UserDoc } from "../../types";
import { badRequest, conflict, notFound } from "../../utils/errors";
import { createNotification } from "../../utils/notifications";
import { buildUserIdQuery, toObjectId } from "../../utils/objectId";

export async function applyForSeller(req: Request, res: Response) {
  const user = req.user!;
  if (user.role === "admin") {
    throw badRequest("Admin accounts cannot apply to become a seller");
  }
  if (user.role === "seller" && user.sellerStatus === "approved") {
    throw conflict("Your account is already an approved seller");
  }

  const appsCol = await getCollection<Omit<SellerApplicationDoc, "_id">>("sellerApplications");
  const existingPending = await appsCol.findOne({
    userId: user.id,
    status: "pending",
  });

  if (existingPending) {
    throw conflict("You already have a pending seller application under review");
  }

  const { businessName, businessDescription, nidOrDocument } = req.body;
  const now = new Date();

  const result = await appsCol.insertOne({
    userId: user.id,
    businessName,
    businessDescription,
    nidOrDocument,
    status: "pending",
    createdAt: now,
  });

  const usersCol = await getCollection<UserDoc>("users");
  await usersCol.updateOne(buildUserIdQuery(user.id), {
    $set: {
      businessName,
      businessDescription,
      sellerStatus: "pending",
      updatedAt: now,
    },
  });

  res.status(201).json({
    success: true,
    message: "Seller application submitted and is awaiting admin approval",
    data: {
      _id: String(result.insertedId),
      userId: user.id,
      businessName,
      businessDescription,
      nidOrDocument,
      status: "pending",
      createdAt: now,
    },
  });
}

export async function getMySellerApplication(req: Request, res: Response) {
  const appsCol = await getCollection<SellerApplicationDoc>("sellerApplications");
  const latest = await appsCol
    .find({ userId: req.user!.id })
    .sort({ createdAt: -1 })
    .limit(1)
    .toArray();

  res.json({
    success: true,
    data: latest[0] ? { ...latest[0], _id: String(latest[0]._id) } : null,
    userRole: req.user!.role,
    sellerStatus: req.user!.sellerStatus || null,
  });
}

export async function listSellerApplications(req: Request, res: Response) {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const match: Record<string, unknown> = {};
  if (status && ["pending", "approved", "rejected"].includes(status)) {
    match.status = status;
  }

  const appsCol = await getCollection<SellerApplicationDoc>("sellerApplications");
  const apps = await appsCol.find(match).sort({ createdAt: -1 }).toArray();

  const usersCol = await getCollection<UserDoc>("users");
  const enriched = await Promise.all(
    apps.map(async (app) => {
      const applicant = await usersCol.findOne(buildUserIdQuery(app.userId));
      return {
        ...app,
        _id: String(app._id),
        applicant: applicant
          ? {
              id: String(applicant._id),
              name: applicant.name,
              email: applicant.email,
              profileImage: applicant.profileImage || applicant.image || "",
              phone: applicant.phone || "",
              role: applicant.role,
              sellerStatus: applicant.sellerStatus,
            }
          : null,
      };
    })
  );

  res.json({ success: true, data: enriched });
}

export async function reviewSellerApplication(req: Request, res: Response) {
  const appId = toObjectId(String(req.params.id), "application ID");
  const { status, rejectionReason } = req.body as {
    status: "approved" | "rejected";
    rejectionReason?: string;
  };

  const appsCol = await getCollection<SellerApplicationDoc>("sellerApplications");
  const application = await appsCol.findOne({ _id: appId });
  if (!application) throw notFound("Seller application not found");

  if (application.status !== "pending") {
    throw badRequest(`This application has already been ${application.status}`);
  }

  const now = new Date();
  await appsCol.updateOne(
    { _id: appId },
    {
      $set: {
        status,
        rejectionReason: status === "rejected" ? rejectionReason || "Did not meet verification criteria" : undefined,
        reviewedBy: req.user!.id,
        reviewedAt: now,
      },
    }
  );

  const usersCol = await getCollection<UserDoc>("users");
  if (status === "approved") {
    await usersCol.updateOne(buildUserIdQuery(application.userId), {
      $set: {
        role: "seller",
        sellerStatus: "approved",
        businessName: application.businessName,
        businessDescription: application.businessDescription,
        updatedAt: now,
      },
    });
    await createNotification({
      userId: application.userId,
      title: "Seller Application Approved",
      message: `Congratulations! Your seller account for "${application.businessName}" is now approved. You can start creating listings.`,
      type: "seller",
      link: "/dashboard/seller",
    });
  } else {
    // Rejection keeps existing buyers as "user" and sets sellerStatus to "rejected"
    const applicant = await usersCol.findOne(buildUserIdQuery(application.userId));
    await usersCol.updateOne(buildUserIdQuery(application.userId), {
      $set: {
        role: applicant?.role === "seller" ? "seller" : "user",
        sellerStatus: "rejected",
        updatedAt: now,
      },
    });
    await createNotification({
      userId: application.userId,
      title: "Seller Application Rejected",
      message: rejectionReason
        ? `Your seller application was not approved: ${rejectionReason}`
        : "Your seller application was not approved. Please review your details and re-apply.",
      type: "seller",
      link: "/dashboard/user/become-seller",
    });
  }

  res.json({
    success: true,
    message: `Seller application ${status}`,
  });
}
