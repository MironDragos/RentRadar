// Facebook groups we post to, and their rules (src/config/fbGroups.json).
import { readFileSync } from "node:fs";

export type GroupMode = "native" | "share" | "reply" | "blocked";
export type FbGroup = {
  /** Short id, also used in tracked links: src=fb-<slug>-<ddmm>. */
  slug: string;
  name: string;
  url: string;
  /**
   * native: we write the post in the group; share: we share the Page's post;
   * reply: no posts of our own, only answers to people's requests (npm run fb:reply); blocked: nothing.
   */
  mode: GroupMode;
  /** Highest monthly rent (€) the group accepts; null: no limit. */
  maxPrice: number | null;
  /** May the post say "we post these daily on the Page" (follow line)? */
  allowFollowLine: boolean;
  allowHashtags: boolean;
  notes: string;
};

const MODES: readonly GroupMode[] = ["native", "share", "reply", "blocked"];
const FILE = new URL("../config/fbGroups.json", import.meta.url);

/** Throws with the group and field when the config is wrong, so a typo can't slip into a post. */
export function parseGroups(raw: unknown): FbGroup[] {
  if (!Array.isArray(raw)) throw new Error("fbGroups.json: expected an array");
  const seen = new Set<string>();
  return raw.map((g: any, i) => {
    const at = `fbGroups.json[${i}]${g?.slug ? ` (${g.slug})` : ""}`;
    if (typeof g?.slug !== "string" || !/^[a-z0-9]{2,40}$/.test(g.slug)) throw new Error(`${at}: slug must be 2-40 lowercase letters/digits`);
    if (seen.has(g.slug)) throw new Error(`${at}: duplicate slug`);
    seen.add(g.slug);
    if (typeof g.name !== "string" || !g.name) throw new Error(`${at}: name missing`);
    if (typeof g.url !== "string" || !/^https:\/\/(www\.)?facebook\.com\//.test(g.url)) throw new Error(`${at}: url must be a facebook.com link`);
    if (!MODES.includes(g.mode)) throw new Error(`${at}: mode must be ${MODES.join(" | ")}`);
    if (g.maxPrice !== null && !(Number.isFinite(g.maxPrice) && g.maxPrice > 0)) throw new Error(`${at}: maxPrice must be a positive number or null`);
    for (const k of ["allowFollowLine", "allowHashtags"]) if (typeof g[k] !== "boolean") throw new Error(`${at}: ${k} must be true or false`);
    return {
      slug: g.slug, name: g.name, url: g.url, mode: g.mode, maxPrice: g.maxPrice,
      allowFollowLine: g.allowFollowLine, allowHashtags: g.allowHashtags, notes: String(g.notes ?? ""),
    };
  });
}

export const loadGroups = (): FbGroup[] => parseGroups(JSON.parse(readFileSync(FILE, "utf8")));

/** Groups we write our own post for (fb:draft makes one variant each). */
export const nativeGroups = (groups = loadGroups()) => groups.filter((g) => g.mode === "native");

/** Groups where we only answer requests (no posts of our own). */
export const replyGroups = (groups = loadGroups()) => groups.filter((g) => g.mode === "reply");
