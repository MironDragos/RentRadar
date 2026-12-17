// npm run fb:log: records a Facebook group post by hand (fb_group_post, 028). Facebook
// doesn't let the Page read group insights, so copy the numbers from the post.
//   npm run fb:log -- --group preturimici --variant lista --views 1200 --comments 4 --reactions 15
//   npm run fb:log -- --group preturimici --date 2026-12-16 --views 800 --note "fără poză"
//   npm run fb:log -- --list          the last 10 rows
// --date defaults to today in Chișinău. The weekly summary (fb:stats) adds the clicks
// on links tagged fb-<group>-<ddmm>[-<variant>] and shows clicks per 100 views.
import "dotenv/config";
import { pathToFileURL } from "node:url";
import type { Pool } from "pg";
import { chisinauDate } from "../telegram/channel.js";
import { loadGroups, type FbGroup } from "./groups.js";
import { checkVariant } from "./links.js";

export type GroupPostRow = {
  posted_on: string;
  group_slug: string;
  variant: string | null;
  views: number | null;
  comments: number | null;
  reactions: number | null;
  note: string | null;
};

export const LOG_USAGE =
  "Usage: npm run fb:log -- --group <slug> [--variant <slug>] [--views N] [--comments N] [--reactions N] [--date YYYY-MM-DD] [--note \"...\"]\n" +
  "       npm run fb:log -- --list";

const FLAGS = ["group", "variant", "views", "comments", "reactions", "date", "note"] as const;
type Flag = (typeof FLAGS)[number];

const count = (flag: string, v: string): number => {
  // "1.2K" / "1,2K" as Facebook shows it, or a plain number ("1 200" too).
  const m = /^(\d+(?:[.,]\d+)?)\s*([kK])?$/.exec(v.replace(/\s/g, ""));
  const n = m ? Math.round(Number(m[1]!.replace(",", ".")) * (m[2] ? 1000 : 1)) : NaN;
  if (!Number.isInteger(n) || n < 0) throw new Error(`--${flag} must be a whole number ≥ 0 (or like 1.2K), got "${v}"`);
  return n;
};

/** The row from CLI arguments; throws with the reason on a typo. groups: the known slugs (fbGroups.json). */
export function parseLogArgs(argv: string[], today: string, groups: Pick<FbGroup, "slug">[]): GroupPostRow {
  const got: Partial<Record<Flag, string>> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const eq = /^--([a-z]+)=(.*)$/s.exec(a);
    const name = eq ? eq[1]! : a.startsWith("--") ? a.slice(2) : null;
    if (!name || !(FLAGS as readonly string[]).includes(name)) throw new Error(`unknown argument "${a}"`);
    const v = eq ? eq[2]! : argv[++i];
    if (v === undefined || (!eq && v.startsWith("--"))) throw new Error(`--${name} needs a value`);
    got[name as Flag] = v;
  }
  const group = got.group?.trim().toLowerCase();
  if (!group) throw new Error("--group is required");
  if (!groups.some((g) => g.slug === group)) {
    throw new Error(`unknown group "${group}"; known: ${groups.map((g) => g.slug).join(", ")}`);
  }
  const date = got.date?.trim() ?? today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || date > today) {
    throw new Error(`--date must be YYYY-MM-DD, not in the future, got "${date}"`);
  }
  const note = got.note?.trim() || null;
  return {
    posted_on: date,
    group_slug: group,
    variant: got.variant !== undefined ? checkVariant(got.variant) : null,
    views: got.views !== undefined ? count("views", got.views) : null,
    comments: got.comments !== undefined ? count("comments", got.comments) : null,
    reactions: got.reactions !== undefined ? count("reactions", got.reactions) : null,
    note: note ? note.slice(0, 500) : null,
  };
}

/** Saves the post; returns its id. */
export async function saveGroupPost(db: Pool, r: GroupPostRow): Promise<number> {
  const out = await db.query(
    `INSERT INTO fb_group_post (posted_on, group_slug, variant, views, comments, reactions, note)
     VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
    [r.posted_on, r.group_slug, r.variant, r.views, r.comments, r.reactions, r.note],
  );
  return Number(out.rows[0].id);
}

const show = (v: number | null) => (v === null ? "-" : String(v));

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const argv = process.argv.slice(2);
  let row: GroupPostRow | null = null;
  if (!argv.includes("--list")) {
    try {
      row = parseLogArgs(argv, chisinauDate(), loadGroups());
    } catch (err: any) {
      console.error(`fb:log: ${err.message}\n${LOG_USAGE}`);
      process.exit(1);
    }
  }
  const { DB } = await import("../db/db.js");
  try {
    if (row) {
      const id = await saveGroupPost(DB, row);
      console.log(`Saved #${id}: ${row.posted_on} ${row.group_slug}${row.variant ? `/${row.variant}` : ""}, ` +
        `views ${show(row.views)}, comments ${show(row.comments)}, reactions ${show(row.reactions)}${row.note ? `, "${row.note}"` : ""}`);
    } else {
      const r = await DB.query(
        `SELECT id, to_char(posted_on, 'YYYY-MM-DD') AS d, group_slug, variant, views, comments, reactions, note
         FROM fb_group_post ORDER BY posted_on DESC, id DESC LIMIT 10`,
      );
      if (!r.rows.length) console.log("No group posts logged yet.");
      for (const p of r.rows) {
        console.log(`#${p.id} ${p.d} ${p.group_slug}${p.variant ? `/${p.variant}` : ""}: views ${show(p.views)}, ` +
          `comments ${show(p.comments)}, reactions ${show(p.reactions)}${p.note ? `, "${p.note}"` : ""}`);
      }
    }
  } catch (err: any) {
    const hint = err?.code === "42P01" ? " (apply src/db/migration/028_fb_measure.sql first)" : "";
    console.error(`fb:log: ${err?.message ?? err}${hint}`);
    process.exitCode = 1;
  } finally {
    await DB.end().catch(() => {});
  }
}
