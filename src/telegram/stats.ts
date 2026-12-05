// /stats: how the bot is used. Only the owner (ADMIN_CHAT_ID) gets an answer.
import type { Pool } from "pg";
import { fmt, type Dict } from "./i18n/index.js";
import { esc } from "./format.js";

export type Stats = {
  users: number;
  new7: number;
  active7: number;
  bySource: { source: string | null; n: number }[];
  uses7: { kind: string; n: number }[];
  checks7: number;
  checksInDb: number;
  checksWarned: number;
  /** null until the watch table exists (phase 6). */
  watches: number | null;
};

export const isAdmin = (chatId: number | string) =>
  !!process.env.ADMIN_CHAT_ID && String(chatId) === process.env.ADMIN_CHAT_ID.trim();

export async function ownerStats(db: Pool): Promise<Stats> {
  const [users, sources, uses, checks, watchTable] = await Promise.all([
    db.query(`SELECT count(*)::int AS users,
                count(*) FILTER (WHERE created_at >= now() - interval '7 days')::int AS new7,
                count(*) FILTER (WHERE last_seen_at >= now() - interval '7 days')::int AS active7
              FROM tg_user`),
    db.query(`SELECT source, count(*)::int AS n FROM tg_user GROUP BY source ORDER BY n DESC, source NULLS LAST`),
    db.query(`SELECT kind, count(*)::int AS n FROM tg_event
              WHERE created_at >= now() - interval '7 days' GROUP BY kind ORDER BY n DESC, kind`),
    db.query(`SELECT count(*)::int AS n,
                count(*) FILTER (WHERE payload->>'in_db' = 'true')::int AS in_db,
                count(*) FILTER (WHERE jsonb_array_length(coalesce(payload->'warnings', '[]'::jsonb)) > 0)::int AS warned
              FROM tg_event WHERE kind = 'check' AND created_at >= now() - interval '7 days'`),
    db.query(`SELECT to_regclass('public.tg_watch') IS NOT NULL AS exists`),
  ]);
  const watches = watchTable.rows[0].exists
    ? (await db.query("SELECT count(*)::int AS n FROM tg_watch")).rows[0].n
    : null;
  const u = users.rows[0];
  const c = checks.rows[0];
  return {
    users: u.users,
    new7: u.new7,
    active7: u.active7,
    bySource: sources.rows,
    uses7: uses.rows,
    checks7: c.n,
    checksInDb: c.in_db,
    checksWarned: c.warned,
    watches,
  };
}

const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : "–");

export function statsText(s: Stats, d: Dict): string {
  const lines = [
    `<b>${d.stats.title}</b>`,
    fmt(d.stats.users, { total: s.users, new7: s.new7, active7: s.active7 }),
    "",
    d.stats.bySource,
    ...(s.bySource.length
      ? s.bySource.map((x) => `• ${esc(x.source ?? d.stats.direct)}: ${x.n}`)
      : [`• ${d.stats.none}`]),
    "",
    d.stats.uses,
    ...(s.uses7.length ? s.uses7.map((x) => `• ${x.kind}: ${x.n}`) : [`• ${d.stats.none}`]),
    "",
    fmt(d.stats.checks, { n: s.checks7, inDb: pct(s.checksInDb, s.checks7), warned: pct(s.checksWarned, s.checks7) }),
  ];
  if (s.watches !== null) lines.push(fmt(d.stats.watches, { n: s.watches }));
  return lines.join("\n");
}
