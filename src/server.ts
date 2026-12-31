import app from "./app";
import { connectDB } from "./config/db";
import { env } from "./config/env";

async function startServer() {
  try {
    if (env.mongodbUri) {
      await connectDB();
      console.log("Connected to MongoDB");
    } else {
      console.warn(
        "MONGODB_URI is empty in .env — server started without database connection."
      );
    }

    app.listen(env.port, () => {
      console.log(`Bechedaw.com API server listening on port ${env.port}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

export default app;
