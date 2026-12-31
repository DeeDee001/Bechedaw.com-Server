import { Router } from "express";
import {
  requireApprovedSeller,
  requireRole,
  verifyAuth,
} from "../../middlewares/auth";
import { validateBody } from "../../middlewares/validate";
import {
  adminListAllOrders,
  adminRefundOrder,
  cancelOrder,
  createOrder,
  deliverOrder,
  getBuyerOrders,
  getOrderById,
  getSellerOrders,
  shipOrder,
} from "./orders.controller";
import { createOrderSchema } from "./orders.validation";

const router = Router();

router.use(verifyAuth);

router.post("/", validateBody(createOrderSchema), createOrder);
router.get("/buyer/mine", getBuyerOrders);
router.get("/seller/mine", requireApprovedSeller, getSellerOrders);
router.get("/admin/all", requireRole("admin"), adminListAllOrders);
router.patch("/admin/:id/refund", requireRole("admin"), adminRefundOrder);

router.get("/:id", getOrderById);
router.patch("/:id/ship", requireApprovedSeller, shipOrder);
router.patch("/:id/deliver", deliverOrder);
router.patch("/:id/cancel", cancelOrder);

export default router;
