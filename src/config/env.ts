import dotenv from "dotenv";

dotenv.config();

const parseOrigins = (raw: string | undefined): string[] => {
  if (!raw) return ["http://localhost:3000"];
  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
};

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || "development",
  mongodbUri: process.env.MONGODB_URI?.trim() || "",
  mongodbDbName: process.env.MONGODB_DB_NAME?.trim() || "bechedaw",
  clientUrls: parseOrigins(process.env.CLIENT_URL),
  clientUrl: parseOrigins(process.env.CLIENT_URL)[0] || "http://localhost:3000",
  betterAuthUrl:
    process.env.BETTER_AUTH_URL?.trim() ||
    parseOrigins(process.env.CLIENT_URL)[0] ||
    "http://localhost:3000",
  betterAuthJwksUrl:
    process.env.BETTER_AUTH_JWKS_URL?.trim() ||
    `${
      process.env.BETTER_AUTH_URL?.trim() ||
      parseOrigins(process.env.CLIENT_URL)[0] ||
      "http://localhost:3000"
    }/api/auth/jwks`,
  stripeSecretKey: process.env.STRIPE_SECRET_KEY?.trim() || "",
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET?.trim() || "",
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
  geminiModel: process.env.GEMINI_MODEL?.trim() || "gemini-3.5-flash-lite",
};
