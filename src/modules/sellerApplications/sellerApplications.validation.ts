import { z } from "zod";

export const applySellerSchema = z.object({
  businessName: z.string().trim().min(2, "Business name must be at least 2 characters").max(120),
  businessDescription: z
    .string()
    .trim()
    .min(15, "Please provide at least 15 characters describing what you sell")
    .max(1000),
  nidOrDocument: z
    .string()
    .trim()
    .min(4, "Please provide a valid NID number or verification document link")
    .max(500),
});

export const reviewApplicationSchema = z.object({
  status: z.enum(["approved", "rejected"]),
  rejectionReason: z.string().trim().max(300).optional(),
});
