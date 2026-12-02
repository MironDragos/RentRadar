import { describe, it, expect, afterEach, vi } from "vitest";
import { scrape } from "../src/scraper/scrape.js";

const respond = (status: number, body: string) =>
  vi.stubGlobal("fetch", vi.fn(async () => ({ status, url: "https://999.md/ro/1", text: async () => body })));

describe("scrape", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("throws on a blocked page (403) so the listing is not treated as gone", async () => {
    respond(403, "<html>blocked</html>");
    await expect(scrape("https://999.md/ro/1")).rejects.toThrow("HTTP_403");
  });

  it("throws RATE_LIMITED on 429", async () => {
    respond(429, "");
    await expect(scrape("https://999.md/ro/1")).rejects.toThrow("RATE_LIMITED");
  });

  it("reports a 200 page without listing data as a failure", async () => {
    respond(200, "<html>no data</html>");
    expect(await scrape("https://999.md/ro/1")).toEqual({ ok: false, reason: "no_adview_http_200" });
  });
});
