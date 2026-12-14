import { describe, it, expect } from "vitest";
import { loadGroups, nativeGroups, parseGroups } from "../src/promo/groups.js";

describe("Facebook groups config", () => {
  it("loads the seed: preturimici native ≤ 500 €, the other two blocked", () => {
    const g = loadGroups();
    expect(g.map((x) => [x.slug, x.mode, x.maxPrice])).toEqual([
      ["preturimici", "native", 500], ["chiriedirect", "blocked", null], ["chiriechisinau", "blocked", null],
    ]);
    expect(g[0]).toMatchObject({ allowFollowLine: false, allowHashtags: false });
    expect(nativeGroups(g).map((x) => x.slug)).toEqual(["preturimici"]);
  });

  it("refuses a config with a typo", () => {
    const ok = { slug: "abc", name: "A", url: "https://www.facebook.com/groups/abc", mode: "native", maxPrice: null, allowFollowLine: true, allowHashtags: true, notes: "" };
    expect(() => parseGroups([ok])).not.toThrow();
    expect(() => parseGroups([{ ...ok, mode: "nativ" }])).toThrow(/mode/);
    expect(() => parseGroups([{ ...ok, maxPrice: "500" }])).toThrow(/maxPrice/);
    expect(() => parseGroups([{ ...ok, url: "https://example.com" }])).toThrow(/url/);
    expect(() => parseGroups([{ ...ok, allowHashtags: "no" }])).toThrow(/allowHashtags/);
    expect(() => parseGroups([ok, ok])).toThrow(/duplicate/);
    expect(() => parseGroups([{ ...ok, slug: "Fb-Group" }])).toThrow(/slug/);
  });
});
