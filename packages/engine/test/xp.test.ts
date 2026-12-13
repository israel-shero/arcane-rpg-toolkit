import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import fc from "fast-check";
import { xpCalibrationSchema } from "../../schemas/src/provenance.js";
import { cumulativeXp, roundedXp, upgradeXp } from "../src/xp.js";

const fixture = xpCalibrationSchema.parse(
  JSON.parse(readFileSync(new URL("../../../data/calibration/xp-reference.json", import.meta.url), "utf8")),
);
const pricing = fixture.pricing;

describe("Synthetic cumulative XP pricing", () => {
  it("matches a public arithmetic example, including fractional path independence", () => {
    expect(roundedXp(0, pricing, "reject")).toBe(0);
    expect(roundedXp(5, pricing, "reject")).toBe(340);
    expect(roundedXp(6, pricing, "reject")).toBe(432);
    expect(upgradeXp(5, 5.5, pricing, "reject")).toBe(45);
    expect(upgradeXp(5.5, 6, pricing, "reject")).toBe(47);
    expect(upgradeXp(5, 6, pricing, "reject")).toBe(92);
  });

  it("rejects invalid ranks, pricing and unauthorized ties", () => {
    expect(() => cumulativeXp(-1, pricing)).toThrow(RangeError);
    expect(() => cumulativeXp(1, { ...pricing, base: 0 })).toThrow(RangeError);
    expect(() => upgradeXp(6, 5, pricing, "reject")).toThrow(RangeError);
    const tie = { base: 10, scale: 1, exponent: 1, increment: 30 };
    expect(() => roundedXp(1, tie, "reject")).toThrow(/rounding tie/);
    expect(roundedXp(1, tie, "half-up")).toBe(30);
    expect(roundedXp(1, tie, "half-even")).toBe(0);
  });

  it("charges identical total for fixed-price purchase paths", () => {
    fc.assert(fc.property(
      fc.integer({ min: 0, max: 200 }),
      fc.integer({ min: 0, max: 200 }),
      fc.integer({ min: 0, max: 200 }),
      (start, first, second) => {
        const a = start / 10;
        const b = (start + first) / 10;
        const c = (start + first + second) / 10;
        // Explicit test-only rounding policy; no gameplay default is established.
        expect(upgradeXp(a, c, pricing, "half-up")).toBe(
          upgradeXp(a, b, pricing, "half-up") + upgradeXp(b, c, pricing, "half-up"),
        );
      },
    ), { seed: 73, numRuns: 1000 });
  });
});
