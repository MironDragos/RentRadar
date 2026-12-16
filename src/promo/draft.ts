// npm run fb:draft: today's Facebook post, ready to paste.
//   npm run fb:draft -- --variant lista   tags every link: src=fb-<where>-<ddmm>-lista,
//                                         written to out/fb-YYYY-MM-DD-lista/
//   out/fb-YYYY-MM-DD/page.png, page.txt, comment.txt
//   out/fb-YYYY-MM-DD/group-<slug>.png, .txt, -comment.txt for each "native" group
// Picks monthly flat rents new in the last 3 days, under similar ones, checks each
// live on the source site, and appends the chosen ids to out/used.json so they
// aren't posted twice. Reads the database only.
import "dotenv/config";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Pool } from "pg";
import { verifyAd } from "../api/verify.js";
import { chisinauDate } from "../telegram/channel.js";
import { nativeGroups, type FbGroup } from "./groups.js";
import { postHtml, renderPng } from "./image.js";
import { takeVariant } from "./links.js";
import { DRAFT_RULES, draftCandidates, pickVerified, shockOf, type CheckLog, type Pick, type VerifyFn } from "./pick.js";
import { commentText, groupOptions, postText, textProblems } from "./text.js";

export type DraftFile = { name: string; text?: string; html?: string };
export type Draft = { files: DraftFile[]; usedIds: number[]; notes: string[] };

/** The shock offer first, then the others by saving. */
const arrange = (picks: Pick[]) => {
  const shock = shockOf(picks);
  return { shock, others: picks.filter((p) => p !== shock) };
};

/** Everything the run writes, built in memory (tests call this). */
export async function buildDraft(
  db: Pool, o: { day: string; used: number[]; verify: VerifyFn; groups: FbGroup[]; log?: CheckLog; variant?: string | null },
): Promise<Draft> {
  const notes: string[] = [];
  const seen = new Map<number, boolean>();
  const cands = await draftCandidates(db, o.used);
  const picks = await pickVerified(cands, o.verify, DRAFT_RULES.count, seen, o.log);
  if (picks.length < DRAFT_RULES.count) {
    throw new Error(`only ${picks.length} of ${DRAFT_RULES.count} listings passed the live check (${cands.length} candidates)`);
  }
  const files: DraftFile[] = [];
  const used = new Set(picks.map((p) => p.id));
  const add = (prefix: string, set: Pick[], where: string, text: string) => {
    const { shock, others } = arrange(set);
    files.push({ name: `${prefix}.png`, html: postHtml(shock, others, o.day) });
    files.push({ name: `${prefix}.txt`, text });
    files.push({ name: `${prefix === "page" ? "comment" : `${prefix}-comment`}.txt`, text: commentText([shock, ...others], where, o.day, o.variant) });
  };
  const page = arrange(picks);
  add("page", picks, "page", postText(page.shock, page.others));

  for (const g of o.groups) {
    const fits = (p: Pick) => g.maxPrice === null || p.price <= g.maxPrice;
    const set = picks.filter(fits);
    if (set.length < DRAFT_RULES.count) {
      const more = await pickVerified(cands.filter((c) => fits(c) && !set.includes(c)), o.verify, DRAFT_RULES.count - set.length, seen, o.log);
      set.push(...more);
    }
    if (set.length === 0) {
      notes.push(`${g.slug}: no verified listing at or under ${g.maxPrice} €, no variant`);
      continue;
    }
    if (set.length < DRAFT_RULES.count) notes.push(`${g.slug}: only ${set.length} listing(s) at or under ${g.maxPrice} €`);
    set.forEach((p) => used.add(p.id));
    const a = arrange(set);
    add(`group-${g.slug}`, set, g.slug, postText(a.shock, a.others, groupOptions(g)));
  }

  for (const f of files) {
    const bad = f.text ? textProblems(f.text) : [];
    if (bad.length) throw new Error(`${f.name}: ${bad.join(", ")}`);
  }
  return { files, usedIds: [...used], notes };
}

export const USED_FILE = "out/used.json";

export function readUsed(file = USED_FILE): number[] {
  if (!existsSync(file)) return [];
  const v = JSON.parse(readFileSync(file, "utf8"));
  return Array.isArray(v) ? v.filter((x) => Number.isInteger(x)) : [];
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let variant: string | null = null;
  try {
    const args = takeVariant(process.argv.slice(2));
    if (args.rest.length) throw new Error(`unknown argument(s): ${args.rest.join(" ")}`);
    variant = args.variant;
  } catch (err: any) {
    console.error(`fb:draft: ${err.message}\nUsage: npm run fb:draft [-- --variant lista]`);
    process.exit(1);
  }
  const { DB } = await import("../db/db.js");
  // Reads only: one read-only transaction (never a session SET through the pooler).
  const client = await DB.connect();
  await client.query("BEGIN TRANSACTION READ ONLY");
  const day = chisinauDate();
  const dir = join("out", `fb-${day}${variant ? `-${variant}` : ""}`);
  try {
    const used = readUsed();
    const draft = await buildDraft(client as unknown as Pool, {
      day, used, verify: verifyAd, groups: nativeGroups(), variant,
      log: (id, res) => console.error(`  check ${id}: ${res}`),
    });
    mkdirSync(dir, { recursive: true });
    for (const f of draft.files) {
      const path = join(dir, f.name);
      if (f.html) await renderPng(f.html, path);
      else writeFileSync(path, `${f.text}\n`);
      if (f.text) console.log(`\n── ${path}\n${f.text}`);
    }
    writeFileSync(USED_FILE, `${JSON.stringify([...new Set([...used, ...draft.usedIds])])}\n`);
    for (const n of draft.notes) console.error(`note: ${n}`);
    console.log(`\nWritten to ${dir}/ (images: ${draft.files.filter((f) => f.html).map((f) => f.name).join(", ")}).`);
  } catch (err: any) {
    console.error(`fb:draft: ${err?.message ?? err}`);
    process.exitCode = 1;
  } finally {
    await client.query("ROLLBACK").catch(() => {});
    client.release();
    await DB.end();
  }
}
