import { describe, it, expect } from "vitest";
import { planLinks, type PlanRow } from "../src/scripts/linkDuplicates.js";

const day = (d: number) => new Date(Date.UTC(2026, 8, 1) + d * 86_400_000);

let nextId = 1;
const ad = (o: Partial<PlanRow> & { from: number; to: number }): PlanRow => {
  const { from, to, ...rest } = o;
  return {
    id: nextId++, street: "spartacus", house_number: "36", zone: "Botanica", rooms: 1,
    floor: 12, offer_type: "Vând", m2: 49, price: 98000, active: false,
    first_date: day(from), last_check: day(to), ...rest,
  };
};

describe("planLinks", () => {
  it("links a repost chain and records its price changes", () => {
    const a = ad({ from: 0, to: 10 });
    const b = ad({ from: 15, to: 30 });
    const c = ad({ from: 35, to: 50, price: 105000, active: true });
    const plan = planLinks([c, a, b]);
    expect(plan.links).toEqual([
      { id: b.id, canonicalId: a.id },
      { id: c.id, canonicalId: a.id },
    ]);
    expect(plan.priceChanges).toEqual([
      { canonicalId: a.id, oldPrice: 98000, newPrice: 105000, date: c.first_date },
    ]);
  });

  it("takes the apartment's current state from its newest ad", () => {
    const a = ad({ from: 0, to: 10 });
    const b = ad({ from: 15, to: 30, active: true });
    expect(planLinks([a, b]).canonicalUpdates).toEqual([{ canonicalId: a.id, fromId: b.id }]);
  });

  it("starts a new apartment after a gap of more than 60 days", () => {
    const a = ad({ from: 0, to: 10 });
    const b = ad({ from: 75, to: 80 });
    const plan = planLinks([a, b]);
    expect(plan.links).toEqual([]);
    expect(plan.canonicalUpdates).toEqual([]);
  });

  it("does not link a different apartment in the same building", () => {
    const a = ad({ from: 0, to: 10 });
    const b = ad({ from: 15, to: 30, floor: 3 });
    expect(planLinks([a, b]).links).toEqual([]);
  });

  it("lists leftover test rows as junk and never links them", () => {
    const a = ad({ from: 0, to: 10 });
    const junk = ad({ from: 1, to: 2, offer_type: "sale" });
    const plan = planLinks([a, junk]);
    expect(plan.junkIds).toEqual([junk.id]);
    expect(plan.links).toEqual([]);
  });
  it("takes the current state from the newest active ad when the newest ad is offline", () => {
    const a = ad({ from: 0, to: 10, active: true });
    const b = ad({ from: 15, to: 30, active: false });
    expect(planLinks([a, b]).canonicalUpdates).toEqual([{ canonicalId: a.id, fromId: a.id }]);
  });
  it("does not link ads that were online at the same time", () => {
    const a = ad({ from: 0, to: 30 });
    const b = ad({ from: 15, to: 40 });
    expect(planLinks([a, b]).links).toEqual([]);
  });
  it("does not link an ad that overlaps another ad already in the apartment", () => {
    const a = ad({ from: 0, to: 10 });
    const b = ad({ from: 15, to: 40 });
    const c = ad({ from: 16, to: 30 });
    expect(planLinks([a, b, c]).links).toEqual([{ id: b.id, canonicalId: a.id }]);
  });
});
