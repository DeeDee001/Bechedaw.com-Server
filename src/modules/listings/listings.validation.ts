import { z } from "zod";

const imageItemSchema = z
  .string()
  .trim()
  .refine(
    (val) =>
      val.startsWith("https://") ||
      val.startsWith("http://") ||
      val.startsWith("data:image/"),
    "Each image must be a valid URL or uploaded image"
  );

export const createListingSchema = z.object({
  title: z.string().trim().min(4, "Title must be at least 4 characters").max(140),
  description: z
    .string()
    .trim()
    .min(20, "Description must be at least 20 characters")
    .max(3000),
  images: z
    .array(imageItemSchema)
    .min(1, "At least one product image is required")
    .max(6, "Maximum 6 images allowed"),
  price: z.coerce.number().positive("Price must be greater than 0").max(100000000),
  categoryId: z.string().trim().min(1, "Category is required"),
  condition: z.enum(["new", "like-new", "used", "refurbished"]),
  location: z.string().trim().min(2, "Location is required").max(100),
});

export const updateListingSchema = createListingSchema.partial();

export const adminListingActionSchema = z.object({
  status: z.enum(["active", "approved", "rejected", "pending", "sold"]).optional(),
  isFeatured: z.boolean().optional(),
  rejectionReason: z.string().trim().max(300).optional(),
});
