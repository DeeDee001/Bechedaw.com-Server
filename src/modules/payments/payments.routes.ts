import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth";
import { validateBody } from "../../middlewares/validate";
import {
  adminListAllTransactions,
  createCheckoutSession,
  getMyPaymentHistory,
  verifyStripeSession,
} from "./payments.controller";
import { createCheckoutSessionSchema } from "./payments.validation";

const router = Router();

router.post(
  "/create-checkout-session",
  verifyAuth,
  validateBody(createCheckoutSessionSchema),
  createCheckoutSession
);
router.get("/verify-session", verifyAuth, verifyStripeSession);
router.get("/history", verifyAuth, getMyPaymentHistory);
router.get(
  "/admin/all",
  verifyAuth,
  requireRole("admin"),
  adminListAllTransactions
);

export default router;
