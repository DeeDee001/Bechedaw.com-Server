import { z } from "zod";

export const createReviewSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required"),
  rating: z.coerce.number().int().min(1, "Rating must be 1 to 5").max(5),
  comment: z.string().trim().min(5, "Please write at least 5 characters").max(1000),
});
