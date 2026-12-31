import { Router } from "express";
import { verifyAuth } from "../../middlewares/auth";
import { validateBody } from "../../middlewares/validate";
import {
  getMyNotifications,
  getMyProfile,
  getMyWishlist,
  markAllNotificationsRead,
  markNotificationRead,
  toggleWishlist,
  updateMyProfile,
} from "./users.controller";
import { updateProfileSchema } from "./users.validation";

const router = Router();

router.use(verifyAuth);

router.get("/me", getMyProfile);
router.patch("/me", validateBody(updateProfileSchema), updateMyProfile);
router.get("/me/wishlist", getMyWishlist);
router.post("/me/wishlist/:listingId", toggleWishlist);
router.get("/me/notifications", getMyNotifications);
router.patch("/me/notifications/read-all", markAllNotificationsRead);
router.patch("/me/notifications/:id/read", markNotificationRead);

export default router;
