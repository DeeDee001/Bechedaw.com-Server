import { Router } from "express";
import {
  optionalAuth,
  requireApprovedSeller,
  requireRole,
  verifyAuth,
} from "../../middlewares/auth";
import { validateBody } from "../../middlewares/validate";
import {
  adminDeleteListing,
  adminListAllListings,
  adminUpdateListingStatus,
  createListing,
  deleteSellerListing,
  getListingById,
  getListingLocations,
  getMySellerListings,
  getPublicListings,
  updateSellerListing,
} from "./listings.controller";
import {
  adminListingActionSchema,
  createListingSchema,
  updateListingSchema,
} from "./listings.validation";

const router = Router();

// Public routes
router.get("/", getPublicListings);
router.get("/locations", getListingLocations);

// Seller routes (must appear before /:id)
router.get(
  "/seller/mine",
  verifyAuth,
  requireApprovedSeller,
  getMySellerListings
);
router.post(
  "/",
  verifyAuth,
  requireApprovedSeller,
  validateBody(createListingSchema),
  createListing
);
router.patch(
  "/:id",
  verifyAuth,
  requireApprovedSeller,
  validateBody(updateListingSchema),
  updateSellerListing
);
router.delete(
  "/:id",
  verifyAuth,
  requireApprovedSeller,
  deleteSellerListing
);

// Admin routes
router.get(
  "/admin/all",
  verifyAuth,
  requireRole("admin"),
  adminListAllListings
);
router.patch(
  "/admin/:id/status",
  verifyAuth,
  requireRole("admin"),
  validateBody(adminListingActionSchema),
  adminUpdateListingStatus
);
router.delete(
  "/admin/:id",
  verifyAuth,
  requireRole("admin"),
  adminDeleteListing
);

// Public / optionalAuth single listing detail
router.get("/:id", optionalAuth, getListingById);

export default router;
