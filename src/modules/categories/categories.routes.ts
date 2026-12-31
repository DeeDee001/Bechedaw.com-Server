import { Router } from "express";
import { optionalAuth, requireRole, verifyAuth } from "../../middlewares/auth";
import { validateBody } from "../../middlewares/validate";
import {
  createCategory,
  deleteCategory,
  getCategoryById,
  listCategories,
  updateCategory,
} from "./categories.controller";
import {
  createCategorySchema,
  updateCategorySchema,
} from "./categories.validation";

const router = Router();

router.get("/", optionalAuth, listCategories);
router.get("/:id", getCategoryById);

router.post(
  "/",
  verifyAuth,
  requireRole("admin"),
  validateBody(createCategorySchema),
  createCategory
);
router.patch(
  "/:id",
  verifyAuth,
  requireRole("admin"),
  validateBody(updateCategorySchema),
  updateCategory
);
router.delete("/:id", verifyAuth, requireRole("admin"), deleteCategory);

export default router;
