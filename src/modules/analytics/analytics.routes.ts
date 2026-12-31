import { Router } from "express";
import {
  requireApprovedSeller,
  requireRole,
  verifyAuth,
} from "../../middlewares/auth";
import {
  getAdminAnalytics,
  getSellerAnalytics,
  getUserAnalytics,
} from "./analytics.controller";

const router = Router();

router.get("/user", verifyAuth, getUserAnalytics);
router.get("/seller", verifyAuth, requireApprovedSeller, getSellerAnalytics);
router.get("/admin", verifyAuth, requireRole("admin"), getAdminAnalytics);

export default router;
