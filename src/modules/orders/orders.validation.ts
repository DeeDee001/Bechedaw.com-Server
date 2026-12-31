import { z } from "zod";

export const createOrderSchema = z.object({
  listingId: z.string().trim().min(1, "Listing ID is required"),
  shippingAddress: z.object({
    fullName: z.string().trim().min(2, "Recipient name is required").max(100),
    phone: z.string().trim().min(6, "Valid phone number is required").max(30),
    address: z.string().trim().min(5, "Street address is required").max(300),
    city: z.string().trim().min(2, "City is required").max(80),
    notes: z.string().trim().max(400).optional().default(""),
  }),
});
