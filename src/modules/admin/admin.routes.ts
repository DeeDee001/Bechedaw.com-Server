import { Router } from "express";
import { requireRole, verifyAuth } from "../../middlewares/auth";
import {
  adminGetUserDetails,
  adminListSellers,
  adminListUsers,
  adminPromoteToSeller,
  adminToggleBanUser,
} from "./admin.controller";

const router = Router();
router.use(verifyAuth, requireRole("admin"));

router.get("/users", adminListUsers);
router.get("/users/:id", adminGetUserDetails);
router.patch("/users/:id/ban", adminToggleBanUser);
router.patch("/users/:id/promote-seller", adminPromoteToSeller);
router.get("/sellers", adminListSellers);

export default router;
