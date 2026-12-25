// GET /inbox-wake: is somebody waiting for an answer in the Page's private messages?
// Supabase calls it every few minutes (migration 031). When there is a message it has
// not signalled yet, it starts the "Wake" workflow, which comments on the pull request
// that the Claude thread watches; the thread then reads the inbox itself (promo/inbox.ts).
// So an empty check costs no tokens. Nothing about the person leaves this function:
// not in the answer, the logs, or the workflow's inputs (the repository is public).
//
// The secret is made by the migration and lives only in the inbox_wake row, so nobody
// has to copy one between Supabase and Vercel.
import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import type { Pool } from "pg";
import { clientFromEnv, waiting, type InboxClient, type Platform } from "../promo/inbox.js";
import { chisinauHour } from "./cron.js";
import { dispatchWorkflow } from "./github.js";

export const WAKE_WORKFLOW = "wake.yml";
/** Answers go out between these hours, Chișinău time; a night message is signalled in the morning. */
export const WAKE_FROM_HOUR = 9;
export const WAKE_UNTIL_HOUR = 22;
const PLATFORMS: readonly Platform[] = ["messenger", "instagram"];

export type InboxWakeDeps = {
  db: () => Pool;
  /** The inbox client (tests pass a fake); default: from FB_INBOX_TOKEN, null when unset. */
  inbox?: () => InboxClient | null;
  fetch?: typeof fetch;
  now?: () => Date;
};

type Row = { secret: string; pr: number | null; signalled: string[] };

const sameSecret = (given: string, want: string) => {
  const a = Buffer.from(given);
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
};

const inboxFromEnv = () => (process.env.FB_INBOX_TOKEN?.trim() ? clientFromEnv() : null);

export function inboxWakeRouter(deps: InboxWakeDeps): Router {
  const r = Router();
  r.get("/", async (req, res) => {
    res.set("Cache-Control", "no-store");
    const now = (deps.now ?? (() => new Date()))();
    let row: Row | undefined;
    try {
      row = (await deps.db().query<Row>("SELECT secret, pr, signalled FROM inbox_wake")).rows[0];
    } catch {
      res.status(503).json({ status: "database unavailable" });
      return;
    }
    if (!row || !sameSecret(req.get("authorization") ?? "", `Bearer ${row.secret}`)) {
      res.status(401).json({ error: "unauthorized" });
      return;
    }
    const finish = async (code: number, status: string, signalled: string[] | null = null) => {
      await deps.db().query(
        "UPDATE inbox_wake SET checked_at = now(), status = $1, signalled = COALESCE($2, signalled)", [status, signalled],
      ).catch(() => undefined);
      res.status(code).json({ status });
    };

    const hour = chisinauHour(now);
    if (hour < WAKE_FROM_HOUR || hour > WAKE_UNTIL_HOUR) return finish(200, "outside hours");
    if (!row.pr) return finish(200, "no pull request set");
    const client = (deps.inbox ?? inboxFromEnv)();
    if (!client) return finish(500, "FB_INBOX_TOKEN is not set");

    // One platform failing must not hide a message on the other.
    const reads = await Promise.allSettled(PLATFORMS.map((p) => waiting(client, now, p)));
    const errors = reads.flatMap((x, i) => (x.status === "rejected" ? [`${PLATFORMS[i]}: ${String(x.reason?.message ?? x.reason).slice(0, 200)}`] : []));
    const ids = reads.flatMap((x) => (x.status === "fulfilled" ? x.value.map((c) => c.messages.at(-1)!.id) : []));
    const fresh = ids.some((id) => !row.signalled.includes(id));
    if (!fresh) {
      return errors.length ? finish(502, errors.join("; ")) : finish(200, ids.length ? "already signalled" : "nobody waiting", ids);
    }
    try {
      const gh = await dispatchWorkflow(WAKE_WORKFLOW, { pr: String(row.pr) }, deps.fetch ?? fetch);
      // Not saved as signalled when it failed: the next check tries again.
      if (!gh?.ok) return finish(502, gh ? `GitHub ${gh.status}` : "GITHUB_DISPATCH_TOKEN is not set");
    } catch {
      return finish(502, "GitHub unreachable");
    }
    // After a failed read keep the old ids too, or that platform would signal twice.
    return finish(200, ["signalled", ...errors].join("; "), errors.length ? [...new Set([...row.signalled, ...ids])] : ids);
  });
  return r;
}
