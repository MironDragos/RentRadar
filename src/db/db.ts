import "dotenv/config";
import { Pool } from "pg";

export const DB = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Supabase needs SSL; the local Docker database does not support it.
  ssl: /localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL ?? "")
    ? false
    : { rejectUnauthorized: false },
  max: 5,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 5000,
  // The nightly refresh runs one ~4-minute statement; without keep-alive the
  // idle connection can be dropped on the way and the reply never arrives.
  keepAlive: true,
  keepAliveInitialDelayMillis: 10000,
});

DB.on("error", (err) => {
  console.error("DB pool error:", err);
});
DB.connect()
  .then((client) => {
    console.log("DB connected OK");
    client.release();
  })
  .catch((err) => {
    console.error("DB connect FAILED:", err);
    if ("errors" in err) console.error("Sub-errors:", err.errors);
  });
