import { z } from "zod";

export const createCheckoutSessionSchema = z.object({
  orderId: z.string().trim().min(1, "Order ID is required"),
});
