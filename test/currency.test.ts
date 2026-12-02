import { describe, it, expect } from "vitest";
import { toEur } from "../src/config/currency.js";

describe("toEur", () => {
  it("keeps EUR", () => expect(toEur(155000, "EUR")).toBe(155000));
  it("converts USD at 1.17", () => expect(toEur(117, "USD")).toBe(100));
  it("converts MDL at 20", () => expect(toEur(2000, "MDL")).toBe(100));
  it("rounds to 2 decimals", () => expect(toEur(45000, "USD")).toBe(38461.54));
  it("throws on unknown currency", () => expect(() => toEur(5, "GBP")).toThrow());
});
