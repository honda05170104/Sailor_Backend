import "dotenv/config";
import express from "express";
import cors from "cors";
import morgan from "morgan";
import connectDB from "./config/db.js";
import methodGuard from "./middleware/methodGuard.js";
import notFound from "./middleware/notFound.js";
import errorHandler from "./middleware/errorHandler.js";
import userRoutes from "./user/routes/index.js";
import managerRoutes from "./manager/routes/index.js";
import { ensureBootstrapManager } from "./manager/services/manager.service.js";
import { ensureGlobalConfig } from "./manager/services/config.service.js";
import { listStores } from "./data/stores.js";
import { listVips } from "./data/vips.js";
import { listPromotions } from "./manager/services/promotion.service.js";
import { listPublicSpecies } from "./manager/services/species.service.js";
import { startAgenda, stopAgenda } from "./jobs/agenda.js";
import { success } from "./utils/response.js";
import asyncHandler from "./middleware/asyncHandler.js";

const app = express();
const PORT = process.env.PORT || 3000;
const corsOrigins = (process.env.CORS_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
const localhostOriginPattern = /^https?:\/\/localhost(?::\d+)?$/;
const requestLogFormat =
  "[:date[iso]] :method :url :status :response-time ms - :res[content-length] bytes - :remote-addr";

app.use(
  cors({
    origin(origin, callback) {
      if (
        !origin ||
        corsOrigins.includes(origin) ||
        localhostOriginPattern.test(origin)
      ) {
        return callback(null, true);
      }

      return callback(new Error(`Origin ${origin} is not allowed by CORS`));
    },
    credentials: true,
  }),
);
app.use(express.json({ limit: "10mb" }));
app.use(morgan(requestLogFormat));
app.use(methodGuard);

app.get("/health", (_req, res) => {
  res.json({ ok: true });
});

app.use("/api/v1/user", userRoutes);
app.use("/api/v1/manager", managerRoutes);
app.get(
  "/api/v1/vips",
  asyncHandler(async (_req, res) => success(res, { vips: listVips() })),
);
app.get(
  "/api/v1/stores",
  asyncHandler(async (_req, res) => success(res, { stores: listStores() })),
);
app.get(
  "/api/v1/promotions",
  asyncHandler(async (_req, res) => {
    const data = await listPromotions({ enabledOnly: true });
    return success(res, data);
  }),
);
app.get(
  "/api/v1/species",
  asyncHandler(async (_req, res) => {
    const data = await listPublicSpecies();
    return success(res, data);
  }),
);

app.use(notFound);
app.use(errorHandler);

async function start() {
  try {
    await connectDB();
    await ensureBootstrapManager();
    await ensureGlobalConfig();
    await startAgenda();
    app.listen(PORT, () => {
      console.log(`Server running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("Failed to start server:", err.message);
    process.exit(1);
  }
}

async function shutdown() {
  try {
    await stopAgenda();
  } catch (error) {
    console.error("Failed to stop agenda:", error?.message || error);
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

start();
