import { describe, it, expect } from "vitest";
import { shouldMarkInactive } from "../src/scraper/runGuard.js";

describe("shouldMarkInactive", () => {
  it("allows the first run", () =>
    expect(shouldMarkInactive({ linksFound: 1000, previousLinksFound: null, rateLimited: false })).toBe(true));
  it("allows exactly 90% of the previous run", () =>
    expect(shouldMarkInactive({ linksFound: 900, previousLinksFound: 1000, rateLimited: false })).toBe(true));
  it("blocks below 90%", () =>
    expect(shouldMarkInactive({ linksFound: 899, previousLinksFound: 1000, rateLimited: false })).toBe(false));
  it("blocks a rate-limited run", () =>
    expect(shouldMarkInactive({ linksFound: 1000, previousLinksFound: 1000, rateLimited: true })).toBe(false));
});
