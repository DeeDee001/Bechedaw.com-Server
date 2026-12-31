import { GoogleGenAI } from "@google/genai";
import { Request, Response } from "express";
import { getCollection } from "../../config/db";
import { env } from "../../config/env";
import { CategoryDoc, ListingDoc } from "../../types";
import { badRequest } from "../../utils/errors";

function extractSearchConstraints(message: string) {
  const lower = message.toLowerCase();

  // Extract price ceiling like "under 30000", "under 30,000 bdt", "below 15000", "max 20000"
  let maxPrice: number | null = null;
  const underMatch = lower.match(/(?:under|below|less than|within|budget|max)\s*(?:bdt|tk|৳)?\s*([\d,]+)/i);
  if (underMatch && underMatch[1]) {
    const parsed = Number(underMatch[1].replace(/,/g, ""));
    if (!Number.isNaN(parsed) && parsed > 0) maxPrice = parsed;
  }

  // Extract keywords (remove stop words)
  const stopWords = new Set([
    "i", "need", "want", "looking", "for", "a", "an", "the", "in", "at", "on",
    "under", "below", "bdt", "tk", "taka", "please", "find", "me", "show",
    "buy", "sell", "some", "any", "good", "cheap", "best", "with", "under",
    "is", "are", "how", "what", "can", "you", "do", "to", "of", "and", "or",
  ]);

  const tokens = lower
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !stopWords.has(w) && !/^\d+$/.test(w));

  return { maxPrice, tokens };
}

export async function chatWithAssistant(req: Request, res: Response) {
  const { message, history } = req.body as {
    message: string;
    history: Array<{ role: "user" | "assistant"; text: string }>;
  };

  if (!env.geminiApiKey) {
    throw badRequest(
      "Bechedaw Assistant is not configured yet. Please add GEMINI_API_KEY in the server .env file."
    );
  }

  const [listingsCol, categoriesCol] = await Promise.all([
    getCollection<ListingDoc>("listings"),
    getCollection<CategoryDoc>("categories"),
  ]);

  const categories = await categoriesCol
    .find({ isActive: true })
    .project({ _id: 1, name: 1, description: 1 })
    .toArray();

  const { maxPrice, tokens } = extractSearchConstraints(message);

  const matchQuery: Record<string, unknown> = {
    status: { $in: ["active", "approved"] },
    isDeleted: { $ne: true },
  };
  if (maxPrice !== null) {
    matchQuery.price = { $lte: maxPrice };
  }
  if (tokens.length > 0) {
    const regexes = tokens.map(
      (t) => new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i")
    );
    matchQuery.$or = [
      { title: { $in: regexes } },
      { description: { $in: regexes } },
      { location: { $in: regexes } },
      { condition: { $in: regexes } },
    ];
  }

  let matchedListings = await listingsCol
    .aggregate([
      { $match: matchQuery },
      { $sort: { isFeatured: -1, views: -1, createdAt: -1 } },
      { $limit: 12 },
      {
        $lookup: {
          from: "categories",
          localField: "categoryId",
          foreignField: "_id",
          as: "category",
        },
      },
      { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
    ])
    .toArray();

  // Fallback to latest active listings if narrow filter yielded 0 so AI can guide the user accurately
  if (matchedListings.length === 0) {
    matchedListings = await listingsCol
      .aggregate([
        { $match: { status: { $in: ["active", "approved"] }, isDeleted: { $ne: true } } },
        { $sort: { isFeatured: -1, createdAt: -1 } },
        { $limit: 10 },
        {
          $lookup: {
            from: "categories",
            localField: "categoryId",
            foreignField: "_id",
            as: "category",
          },
        },
        { $unwind: { path: "$category", preserveNullAndEmptyArrays: true } },
      ])
      .toArray();
  }

  // Only expose safe public listing fields
  const safeListings = matchedListings.map((l) => ({
    id: String(l._id),
    title: l.title,
    priceBDT: l.price,
    condition: l.condition,
    location: l.location,
    category: (l.category as CategoryDoc | undefined)?.name || "General",
    image: l.images?.[0] || "",
  }));

  const safeCategories = categories.map((c) => ({
    id: String(c._id),
    name: c.name,
    description: c.description,
  }));

  const systemInstruction = `You are "Bechedaw Assistant", the helpful shopping assistant for Bechedaw.com, a verified community buy-and-sell marketplace for pre-owned goods in Bangladesh (currency: BDT / ৳).

STRICT RULES:
1. NEVER invent, fabricate, or guess listings, prices, stock, or locations. Only recommend items that appear verbatim in the "AVAILABLE_LISTINGS_JSON" provided below.
2. If no listing in AVAILABLE_LISTINGS_JSON matches the user's exact request (e.g., budget, product, or city), state clearly that no exact match is currently active and suggest the closest real alternatives from AVAILABLE_LISTINGS_JSON or relevant categories from CATEGORIES_JSON.
3. Explain listing conditions honestly: "new" (unopened), "like-new" (minimal wear), "used" (normal pre-owned wear), "refurbished" (tested and restored).
4. Answer platform FAQs accurately:
   - Buying: Browse listings, click Buy Now, confirm shipping address, and pay securely via Stripe checkout.
   - Selling: Register with "I want to Sell" or apply on the Become a Seller page; admins verify applications before sellers can publish listings, and listings go through admin moderation.
   - Payments: Processed securely via Stripe; payment status is verified server-side.
   - Reviews: Buyers can submit one rating & review per order after the order is marked Delivered.
5. Keep replies concise, practical, and friendly (2-5 short sentences or clean bullet points).

CATEGORIES_JSON:
${JSON.stringify(safeCategories)}

AVAILABLE_LISTINGS_JSON:
${JSON.stringify(safeListings)}`;

  const conversationLines = history
    .map((h) => `${h.role === "user" ? "User" : "Assistant"}: ${h.text}`)
    .join("\n");

  const prompt = conversationLines
    ? `${conversationLines}\nUser: ${message}`
    : message;

  try {
    const ai = new GoogleGenAI({ apiKey: env.geminiApiKey });
    const candidateModels = Array.from(
      new Set([env.geminiModel, "gemini-3.5-flash-lite"].filter(Boolean))
    );

    let response: Awaited<ReturnType<typeof ai.models.generateContent>> | null = null;
    let lastError: unknown = null;

    for (const modelName of candidateModels) {
      try {
        response = await ai.models.generateContent({
          model: modelName,
          contents: prompt,
          config: {
            systemInstruction,
            temperature: 0.3,
          },
        });
        break;
      } catch (err) {
        lastError = err;
        const msg = err instanceof Error ? err.message : "";
        const status = (err as { status?: number })?.status;
        if (status === 404 || msg.includes("404") || msg.includes("no longer available")) {
          continue;
        }
        throw err;
      }
    }

    if (!response) {
      throw lastError || new Error("No available Gemini model succeeded");
    }

    const replyText =
      response.text ||
      "I checked our current marketplace listings, please browse our active items below or refine your search.";

    // Pick up to 4 relevant listings whose IDs or keywords appear or match query
    const mentioned = safeListings.filter(
      (item) =>
        replyText.includes(item.id) ||
        replyText.toLowerCase().includes(item.title.toLowerCase().slice(0, 14))
    );
    const recommendations = (mentioned.length > 0 ? mentioned : safeListings).slice(0, 4);

    res.json({
      success: true,
      data: {
        reply: replyText,
        recommendations,
      },
    });
  } catch (err) {
    console.error("Gemini API error:", err);
    res.status(502).json({
      success: false,
      message:
        "Bechedaw Assistant could not reach the AI service right now. Please check GEMINI_API_KEY or try again shortly.",
    });
  }
}
