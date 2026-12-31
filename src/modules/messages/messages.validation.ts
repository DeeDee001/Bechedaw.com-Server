import { z } from "zod";

export const sendMessageSchema = z.object({
  listingId: z.string().trim().min(1),
  receiverId: z.string().trim().min(1),
  content: z.string().trim().min(1, "Message cannot be empty").max(1000),
});
