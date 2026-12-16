import { describe, it, expect } from "vitest";
import { loadGroups, nativeGroups, parseGroups, replyGroups } from "../src/promo/groups.js";

describe("Facebook groups config", () => {
  it("loads the config: preturimici native ≤ 500 €, chiriechisinau blocked, the rest replies only", () => {
    const g = loadGroups();
    expect(g.map((x) => [x.slug, x.mode, x.maxPrice])).toEqual([
      ["preturimici", "native", 500], ["chiriedirect", "reply", null], ["chiriechisinau", "blocked", null],
      ["chiriechisinaugroupmd", "reply", null], ["gazdachirie", "reply", null], ["chirievinzare", "reply", null],
    ]);
    expect(g[0]).toMatchObject({
      name: "Chirie in Chisinau la preturi mici", url: "https://www.facebook.com/groups/1395152004124841",
      allowFollowLine: false, allowHashtags: false,
    });
    expect(nativeGroups(g).map((x) => x.slug)).toEqual(["preturimici"]);
    expect(replyGroups(g).map((x) => x.slug)).toEqual(["chiriedirect", "chiriechisinaugroupmd", "gazdachirie", "chirievinzare"]);
    for (const x of g) expect(x.notes).toMatch(/members \(2026-12-16\)/);
  });

  it("refuses a config with a typo", () => {
    const ok = { slug: "abc", name: "A", url: "https://www.facebook.com/groups/abc", mode: "native", maxPrice: null, allowFollowLine: true, allowHashtags: true, notes: "" };
    expect(() => parseGroups([ok])).not.toThrow();
    expect(parseGroups([{ ...ok, mode: "reply" }])[0]!.mode).toBe("reply");
    expect(() => parseGroups([{ ...ok, mode: "nativ" }])).toThrow(/mode/);
    expect(() => parseGroups([{ ...ok, maxPrice: "500" }])).toThrow(/maxPrice/);
    expect(() => parseGroups([{ ...ok, url: "https://example.com" }])).toThrow(/url/);
    expect(() => parseGroups([{ ...ok, allowHashtags: "no" }])).toThrow(/allowHashtags/);
    expect(() => parseGroups([ok, ok])).toThrow(/duplicate/);
    expect(() => parseGroups([{ ...ok, slug: "Fb-Group" }])).toThrow(/slug/);
  });
});
