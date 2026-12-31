import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth";
import { validateBody } from "../../middlewares/validate";
import {
  applyForSeller,
  getMySellerApplication,
  listSellerApplications,
  reviewSellerApplication,
} from "./sellerApplications.controller";
import {
  applySellerSchema,
  reviewApplicationSchema,
} from "./sellerApplications.validation";

const router = Router();

router.use(verifyAuth);

router.post("/", validateBody(applySellerSchema), applyForSeller);
router.get("/me", getMySellerApplication);
router.get("/", requireRole("admin"), listSellerApplications);
router.patch(
  "/:id/review",
  requireRole("admin"),
  validateBody(reviewApplicationSchema),
  reviewSellerApplication
);

export default router;
