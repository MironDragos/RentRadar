import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import pg from "pg";

const MIGRATIONS_DIR = join(import.meta.dirname, "../../src/db/migration");

/** Pool for the local test database. Never connects to Supabase. */
export function getTestPool(
  url: string | undefined = process.env.TEST_DATABASE_URL,
): pg.Pool {
  if (!url) throw new Error("TEST_DATABASE_URL is not set");
  if (url.includes("supabase")) {
    throw new Error("Refusing to run tests against Supabase");
  }
  return new pg.Pool({ connectionString: url, max: 3 });
}

/** Drops the public schema and re-applies every migration in name order. */
export async function resetTestDb(pool: pg.Pool): Promise<void> {
  const files = readdirSync(MIGRATIONS_DIR)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  const client = await pool.connect();
  try {
    await client.query("DROP SCHEMA IF EXISTS public CASCADE");
    await client.query("CREATE SCHEMA public");
    for (const file of files) {
      await client.query(readFileSync(join(MIGRATIONS_DIR, file), "utf8"));
      // The baseline dump clears search_path for its session; restore it.
      await client.query("SET search_path TO public");
    }
  } finally {
    client.release();
  }
}
