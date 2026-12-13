import { describe, expect, it } from "vitest";
import { validateCatalog, validateDevelopment, validateCapabilities } from "../src/foundations.js";

const provenance = { status: "implementation", references: ["D61", "D69", "D103"], note: "Synthetic schema fixture; not a gameplay calibration" };
const model = { id: "test-model", revision: 1 };
const base = { revision: 1, unit: "normalized", model, provenance };
const catalog = {
  schemaVersion: 1, id: "test-catalog", revision: 1, rulesBaseline: "D107",
  models: [{ ...model, parameters: {}, provenance }],
  attributes: [
    { ...base, id: "sensitivity", kind: "calculated", dependencies: ["perception"] },
    { ...base, id: "perception", kind: "investible", dependencies: [] },
  ],
};
const character = {
  schemaVersion: 1, id: "test-character", revision: 1,
  catalog: { id: catalog.id, revision: catalog.revision },
  investment: { perception: 2 }, innate: { perception: 1 }, xpSpent: 100,
};
const snapshot = {
  character: { id: character.id, revision: character.revision }, catalog: character.catalog,
  permanent: { perception: 1.2, sensitivity: 1.2 },
  effective: { perception: 0.9, sensitivity: 0.9 },
};

describe("D103 M1 versioned definitions", () => {
  it("orders dependencies before dependents without changing input", () => {
    expect(validateCatalog(catalog).order).toEqual(["perception", "sensitivity"]);
    expect(catalog.attributes[0]?.id).toBe("sensitivity");
  });
  it("rejects duplicate IDs, unknown references and cycles", () => {
    const root = catalog.attributes[1]!;
    expect(() => validateCatalog({ ...catalog, attributes: [...catalog.attributes, root] })).toThrow(/Duplicate attribute/);
    expect(() => validateCatalog({ ...catalog, attributes: [{ ...root, dependencies: ["unknown"] }] })).toThrow(/Unknown attribute dependency/);
    expect(() => validateCatalog({ ...catalog, attributes: [{ ...root, dependencies: ["perception"] }] })).toThrow(/cycle/);
    expect(() => validateCatalog({ ...catalog, attributes: [{ ...root, model: { ...model, revision: 2 } }] })).toThrow(/Unknown model revision/);
    expect(() => validateCatalog({ ...catalog, models: [...catalog.models, catalog.models[0]] })).toThrow(/Duplicate model/);
  });
  it("rejects malformed numeric domains and incomplete provenance", () => {
    expect(() => validateDevelopment({ ...character, investment: { perception: -1 } }, catalog)).toThrow();
    expect(() => validateDevelopment({ ...character, xpSpent: Infinity }, catalog)).toThrow();
    expect(() => validateCatalog({ ...catalog, attributes: [{ ...catalog.attributes[1], unit: "" }] })).toThrow();
    expect(() => validateCatalog({ ...catalog, attributes: [{ ...catalog.attributes[1], provenance: { ...provenance, references: [] } }] })).toThrow();
  });
  it("disallows purchased rank on calculated outputs and stale revisions", () => {
    expect(validateDevelopment(character, catalog).investment.perception).toBe(2);
    expect(() => validateDevelopment({ ...character, investment: { sensitivity: 1 } }, catalog)).toThrow(/Invalid investment/);
    expect(() => validateDevelopment({ ...character, catalog: { ...character.catalog, revision: 2 } }, catalog)).toThrow(/revision mismatch/);
  });
  it("keeps effective and permanent capabilities separate and validates complete snapshots", () => {
    const parsed = validateCapabilities(snapshot, character, catalog);
    expect(parsed.permanent.perception).toBe(1.2);
    expect(parsed.effective.perception).toBe(0.9);
    expect(() => validateCapabilities({ ...snapshot, effective: { perception: 1 } }, character, catalog)).toThrow(/exactly/);
    expect(() => validateCapabilities({ ...snapshot, character: { ...snapshot.character, revision: 2 } }, character, catalog)).toThrow(/revision mismatch/);
  });
});
