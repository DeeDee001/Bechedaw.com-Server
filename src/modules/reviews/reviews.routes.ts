import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth";
import { validateBody } from "../../middlewares/validate";
import {
  adminDeleteReview,
  adminListAllReviews,
  createReview,
  getMyReviews,
  getPublicTestimonials,
} from "./reviews.controller";
import { createReviewSchema } from "./reviews.validation";

const router = Router();

router.get("/testimonials", getPublicTestimonials);
router.post("/", verifyAuth, validateBody(createReviewSchema), createReview);
router.get("/mine", verifyAuth, getMyReviews);
router.get("/admin/all", verifyAuth, requireRole("admin"), adminListAllReviews);
router.delete("/admin/:id", verifyAuth, requireRole("admin"), adminDeleteReview);

export default router;
