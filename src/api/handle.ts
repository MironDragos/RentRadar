import type { Request, Response } from "express";

/** Error and not-found answers must never be kept by the CDN. */
export function notFound(res: Response) {
  res.set("Cache-Control", "no-store");
  return res.status(404).json({ error: "not_found" });
}

/** Wraps a handler so any error becomes a logged, uncached 500 instead of a hang. */
export const handle =
  (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response) =>
    fn(req, res).catch((err) => {
      console.error(`V2 ERROR ${req.path}:`, err);
      res.set("Cache-Control", "no-store");
      res.status(500).json({ error: "failed" });
    });
