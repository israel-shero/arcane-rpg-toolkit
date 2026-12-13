import { describe, expect, it } from "vitest";
import { provenanceSchema, xpCalibrationSchema } from "../src/provenance.js";

describe("D103 structural provenance", () => {
  it("requires an explicit status, reference and note", () => {
    expect(provenanceSchema.safeParse({ status: "provisional", references: ["D73"], note: "Fixture only" }).success).toBe(true);
    expect(provenanceSchema.safeParse({ status: "final", references: ["D73"], note: "Invalid" }).success).toBe(false);
    expect(provenanceSchema.safeParse({ status: "accepted", references: [], note: "Missing reference" }).success).toBe(false);
  });

  it("rejects nonpositive XP pricing", () => {
    expect(xpCalibrationSchema.safeParse({
      id: "reference.test",
      schemaVersion: 1,
      revision: 1,
      provenance: { status: "provisional", references: ["D73"], note: "Invalid parameters" },
      pricing: { base: 0, scale: 5, exponent: 2, increment: 10 },
    }).success).toBe(false);
  });
});
