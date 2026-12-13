import { describe, expect, it } from "vitest";
import { roundedXp, roundedXpUnits, upgradeXpUnits, cumulativeXp, type TiePolicy } from "../src/xp.js";
describe("D73 independent verification regressions", () => {
  it("validates all runtime policies including away from ties", () => {
    for (const bad of [null, "unknown"]) {
      expect(() => roundedXp(1, { base: 10, scale: 1, exponent: 1, increment: 30 }, bad as TiePolicy)).toThrow(/policy/);
      expect(() => roundedXp(0, { base: 10, scale: 1, exponent: 1, increment: 30 }, bad as TiePolicy)).toThrow(/policy/);
    }
  });
  it("reproduces exact rational ties and adjacent decimal inputs", () => {
    const tie = { base: 174, scale: 1, exponent: 3, increment: 1 };
    expect(roundedXp(39, tie, "half-up")).toBe(111359957);
    expect(roundedXp(39, tie, "half-even")).toBe(111359956);
    expect(() => roundedXp(39, tie, "reject")).toThrow(/rounding tie/);
    const small = { base: 10, scale: 1, exponent: 1, increment: 30 };
    expect(roundedXp(1 - Number.EPSILON, small, "reject")).toBe(0);
    expect(roundedXp(1 + Number.EPSILON, small, "reject")).toBe(30);
  });
  it("preserves denomination counts for fractional increments", () => {
    const p = { base: 1, scale: 1, exponent: 1, increment: 0.1 };
    expect(roundedXpUnits(.7, p, "reject")).toBe(9);
    expect(upgradeXpUnits(0, .7, p, "reject")).toBe(upgradeXpUnits(0, .2, p, "reject") + upgradeXpUnits(.2, .7, p, "reject"));
  });
  it("reproduces all integral source ranks and a finite large intermediate case", () => {
    const p = { base: 100, scale: 5, exponent: 2, increment: 10 };
    expect(Array.from({length: 11}, (_, rank) => roundedXp(rank, p, "reject"))).toEqual([0,120,290,520,810,1170,1610,2140,2760,3490,4330]);
    expect(cumulativeXp(1e-10, { base: 1e308, scale: 10, exponent: 1, increment: 10 }) / 1e298).toBeCloseTo(1, 8);
  });
});
