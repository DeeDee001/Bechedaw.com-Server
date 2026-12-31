import { getCollection } from "../config/db";
import { NotificationDoc } from "../types";

export async function createNotification(input: {
  userId: string;
  title: string;
  message: string;
  type: NotificationDoc["type"];
  link?: string;
}): Promise<void> {
  try {
    const col = await getCollection<Omit<NotificationDoc, "_id">>("notifications");
    await col.insertOne({
      userId: input.userId,
      title: input.title,
      message: input.message,
      type: input.type,
      link: input.link,
      isRead: false,
      createdAt: new Date(),
    });
  } catch (err) {
    console.error("Failed to create notification:", err);
  }
}
