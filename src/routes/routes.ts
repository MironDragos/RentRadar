import express from "express";
import cors from "cors";
import { v2 } from "../api/v2.js";
import { cronRouter } from "../api/cron.js";
import { inboxWakeRouter } from "../api/inboxWake.js";
import { DB } from "../db/db.js";
import { mountTelegram } from "../telegram/webhook.js";

export const app = express();

const allowedOrigins = [
  "http://localhost:3000",
  "https://vreauchirie.md",
  "https://rent-radar-front.vercel.app",
  process.env.FRONTEND_URL,
].filter(Boolean);

app.use(cors({ origin: allowedOrigins }));
app.use(express.json());
app.use("/v2", v2);
app.use("/cron", cronRouter({ db: () => DB }));
app.use("/inbox-wake", inboxWakeRouter({ db: () => DB }));
mountTelegram(app);
