import { describe, expect, it } from "vitest";
import { resolveAction, outcomeProbabilities, type ResolutionCalibration } from "../src/resolution.js";
const c: ResolutionCalibration = { thresholds: [-.6,-.2,.2,.6], sigma: .25, boundaryPolicy: "half-open-reference" };
const quantity = (base: number) => ({ base, absolute: 0, multiplier: 1 });
describe("D87 positive-ratio reference", () => {
  it("reproduces equal-competence source probabilities", () => {
    const p = outcomeProbabilities(quantity(1),quantity(1),c);
    [.0081975359,.2036578627,.5762892028,.2036578627,.0081975359].forEach((v,i) => expect(p[i]).toBeCloseTo(v,6));
  });
  it("normalizes, reflects and preserves stochastic dominance", () => {
    const previous = [0,0,0,0,0];
    for (let k = 1; k <= 100; k++) {
      const ratio = k/20;
      const p = outcomeProbabilities(quantity(ratio),quantity(1),c);
      const q = outcomeProbabilities(quantity(1),quantity(ratio),c);
      expect(p.reduce((sum,v) => sum+v,0)).toBeCloseTo(1,10);
      for (let j=0;j<5;j++) {
        expect(p[j]!).toBeGreaterThanOrEqual(0);
        expect(p[j]).toBeCloseTo(q[4-j]!,8);
        const tail = p.slice(j).reduce((sum,v) => sum+v,0);
        expect(tail+1e-10).toBeGreaterThanOrEqual(previous[j]!);
        previous[j] = tail;
      }
    }
  });
  it("preserves small tails and uses explicit sample", () => {
    const p = outcomeProbabilities(quantity(Math.exp(-1.9)),quantity(1),c);
    expect(p[4]).toBeGreaterThan(0);
    const result = resolveAction({kind:"positive-ratio",competence:quantity(1),difficulty:quantity(1),calibration:c,normalSample:0});
    expect(result).toEqual({kind:"resolved",outcome:2,mean:0,margin:0});
  });
  it("routes explicit automatic/impossible cases and rejects unhandled zero", () => {
    expect(resolveAction({kind:"impossible",reason:"fixture"}).kind).toBe("impossible");
    expect(resolveAction({kind:"automatic",reason:"fixture",outcome:4})).toMatchObject({outcome:4});
    expect(() => outcomeProbabilities(quantity(0),quantity(1),c)).toThrow(/feasibility/);
    expect(outcomeProbabilities(quantity(1),quantity(1),{...c,sigma:0})).toEqual([0,0,1,0,0]);
    expect(() => outcomeProbabilities(quantity(1),quantity(1),{...c,sigma:-1})).toThrow();
  });
});
