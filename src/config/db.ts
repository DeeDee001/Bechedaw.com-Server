import { Collection, Db, Document, MongoClient } from "mongodb";
import { env } from "./env";

let client: MongoClient | null = null;
let dbInstance: Db | null = null;
let indexesInitialized = false;

export async function connectDB(): Promise<Db> {
  if (dbInstance) return dbInstance;

  if (!env.mongodbUri) {
    throw new Error(
      "MONGODB_URI is not configured in .env. Please add your MongoDB connection string."
    );
  }

  client = new MongoClient(env.mongodbUri);
  await client.connect();
  dbInstance = client.db(env.mongodbDbName);

  if (!indexesInitialized) {
    indexesInitialized = true;
    await ensureIndexes(dbInstance).catch((err) => {
      console.error("Failed to create MongoDB indexes:", err);
    });
  }

  return dbInstance;
}

export async function getCollection<T extends Document = Document>(
  name: string
): Promise<Collection<T>> {
  const db = await connectDB();
  return db.collection<T>(name);
}

async function ensureIndexes(db: Db): Promise<void> {
  await Promise.all([
    db.collection("users").createIndex({ email: 1 }, { unique: true }),
    db.collection("listings").createIndex({ status: 1, categoryId: 1, createdAt: -1 }),
    db.collection("listings").createIndex({ title: "text", description: "text" }),
    db.collection("orders").createIndex({ buyerId: 1, createdAt: -1 }),
    db.collection("orders").createIndex({ sellerId: 1, createdAt: -1 }),
    db.collection("payments").createIndex({ transactionId: 1 }, { unique: true }),
    db.collection("reviews").createIndex({ orderId: 1 }, { unique: true }),
    db.collection("sellerApplications").createIndex({ userId: 1, createdAt: -1 }),
    db.collection("notifications").createIndex({ userId: 1, createdAt: -1 }),
    db.collection("messages").createIndex({ listingId: 1, createdAt: 1 }),
  ]);
}
