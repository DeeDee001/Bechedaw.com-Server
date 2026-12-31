import { z } from "zod";

export const assistantChatSchema = z.object({
  message: z.string().trim().min(1, "Please enter a question or search query").max(800),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        text: z.string().max(1500),
      })
    )
    .max(10)
    .optional()
    .default([]),
});
