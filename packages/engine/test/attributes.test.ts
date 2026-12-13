import { describe, expect, it } from "vitest";
import { foundationalCapability, combatExperience, threatDetection, evaluateAttributes, type AttributeModel, type DetectionCalibration } from "../src/attributes.js";
const root = { gain: .1, proportional: .02 };
const combat = { gain: .2, proportional: .02, transfer: .15 };
const detection: DetectionCalibration = {
  sensitivityWeights: [.5,.25,.1,.15], rateWeights: [.15,.25,.4,.2],
  sensitivityGain: .2, rateGain: .15, referenceLatencyMs: 250,
};
describe("D74 and D70 reference attribute development", () => {
  it("reproduces foundational gains and applies experience transfer once", () => {
    const values = [.5,1,2,5,10].map(a => foundationalCapability(a, 10, root));
    [1.49,2,3.02,6.08,11.18].forEach((expected,i) => expect(values[i]).toBeCloseTo(expected, 10));
    expect(combatExperience(1,2,2,combat)).toBeCloseTo(1.55,10);
    expect(combatExperience(0,0,0,combat)).toBe(0);
  });
  it("reproduces the three D75 source builds (not live workbook variants)", () => {
    const rows = [[0,0,0,0,5,2,142.857],[2,0,1,0,3,1.7695,161.487],[1.5,1.5,1.5,2,0,1.1574,215.549]] as const;
    for (const [p,f,w,e,r,s,t] of rows) {
      const result = threatDetection({ perception: foundationalCapability(1,p,root), focus: foundationalCapability(1,f,root), wit: foundationalCapability(1,w,root), experience: combatExperience(1,e,1,combat) },r,detection);
      expect(result.sensitivity).toBeCloseTo(s,3);
      expect(result.latencyMs).toBeCloseTo(t,2);
    }
  });
  it("rejects invalid domains without inventing zero-capability behavior", () => {
    expect(() => threatDetection({ perception: 0, focus: 1, wit: 1, experience: 1 },0,detection)).toThrow(/zero-domain/);
    expect(() => foundationalCapability(1,-1,root)).toThrow();
    expect(() => combatExperience(1,0,Infinity,combat)).toThrow();
  });
});
describe("D61 dependency graph", () => {
  it("re-evaluates effective upstream inputs instead of double-counting permanent values", () => {
    const provenance = { status: "implementation", references: ["D61","D103"], note: "synthetic graph" };
    const model = { id: "test-model", revision: 1 };
    const base = { revision: 1, unit: "normalized", model, provenance };
    const catalog = { schemaVersion: 1, id: "test-catalog", revision: 1, rulesBaseline: "D107", models: [{ ...model, parameters: {}, provenance }], attributes: [
      { ...base, id: "downstream", kind: "calculated", dependencies: ["upstream"] },
      { ...base, id: "upstream", kind: "investible", dependencies: [] },
    ] };
    const development = { schemaVersion: 1, id: "test-character", revision: 1, catalog: { id: catalog.id, revision: 1 }, investment: { upstream: 2 }, innate: { upstream: 1 }, xpSpent: 100 };
    const fn: AttributeModel = context => context.definition.kind === "investible" ? (context.innate ?? 0) + (context.rank ?? 0) : (context.dependencies.upstream ?? 0) * 2;
    const registry = new Map([["test-model@1",fn]]);
    const result = evaluateAttributes(catalog,development,registry,(id,value) => id === "upstream" ? value * 2 : value);
    expect(result.permanent).toEqual({ upstream: 3, downstream: 6 });
    expect(result.effective).toEqual({ upstream: 6, downstream: 12 });
    expect(development.investment.upstream).toBe(2);
    expect(() => evaluateAttributes(catalog,development,new Map(),(_id,v) => v)).toThrow(/Unimplemented/);
  });
});
