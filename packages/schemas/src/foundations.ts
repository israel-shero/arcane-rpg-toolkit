import { z } from "zod";
import { provenanceSchema } from "./provenance.js";

/** D103: representative M1 contracts, not a complete rules language. */
const id = z.string().regex(/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)*$/);
const revision = z.number().int().positive();
const finite = z.number().finite();
const nonnegative = finite.nonnegative();
const modelRef = z.object({ id, revision }).strict();
const quantity = z.object({
  value: finite,
  unit: z.string().trim().min(1),
  provenance: provenanceSchema,
}).strict();

const definitionBase = {
  id,
  revision,
  unit: z.string().trim().min(1),
  dependencies: z.array(id),
  model: modelRef,
  provenance: provenanceSchema,
};
export const attributeDefinitionSchema = z.discriminatedUnion("kind", [
  z.object({ ...definitionBase, kind: z.literal("investible") }).strict(),
  z.object({ ...definitionBase, kind: z.literal("calculated") }).strict(),
]);

export const modelDefinitionSchema = z.object({
  id, revision, parameters: z.record(z.string(), quantity), provenance: provenanceSchema,
}).strict();

export const catalogSchema = z.object({
  schemaVersion: z.literal(1),
  id, revision,
  rulesBaseline: z.literal("D107"),
  models: z.array(modelDefinitionSchema),
  attributes: z.array(attributeDefinitionSchema).min(1),
}).strict();

export const characterDevelopmentSchema = z.object({
  schemaVersion: z.literal(1),
  id, revision,
  catalog: modelRef,
  investment: z.record(z.string(), nonnegative),
  innate: z.record(z.string(), finite),
  xpSpent: nonnegative,
}).strict();

/** D61/D69: runtime values are separate from purchased ranks. */
export const capabilitySnapshotSchema = z.object({
  character: modelRef,
  catalog: modelRef,
  permanent: z.record(z.string(), finite),
  effective: z.record(z.string(), finite),
}).strict();

export type Catalog = z.infer<typeof catalogSchema>;
export type CharacterDevelopment = z.infer<typeof characterDevelopmentSchema>;
export type CapabilitySnapshot = z.infer<typeof capabilitySnapshotSchema>;

/** Returns dependency-first ordering. No implicit cycles or missing references. */
export function validateCatalog(input: unknown): { catalog: Catalog; order: readonly string[] } {
  const catalog = catalogSchema.parse(input);
  const models = new Set<string>();
  for (const model of catalog.models) {
    const key = model.id + "@" + model.revision;
    if (models.has(key)) throw new Error("Duplicate model revision: " + key);
    models.add(key);
  }
  const attributes = new Map<string, Catalog["attributes"][number]>();
  for (const attribute of catalog.attributes) {
    if (attributes.has(attribute.id)) throw new Error("Duplicate attribute: " + attribute.id);
    attributes.set(attribute.id, attribute);
    if (!models.has(attribute.model.id + "@" + attribute.model.revision)) {
      throw new Error("Unknown model revision for " + attribute.id);
    }
    if (new Set(attribute.dependencies).size !== attribute.dependencies.length) {
      throw new Error("Duplicate dependency for " + attribute.id);
    }
  }
  const active = new Set<string>();
  const done = new Set<string>();
  const order: string[] = [];
  function visit(key: string): void {
    if (done.has(key)) return;
    if (active.has(key)) throw new Error("Dependency cycle at " + key);
    const attribute = attributes.get(key);
    if (!attribute) throw new Error("Unknown attribute dependency: " + key);
    active.add(key);
    for (const dependency of attribute.dependencies) visit(dependency);
    active.delete(key);
    done.add(key);
    order.push(key);
  }
  for (const key of attributes.keys()) visit(key);
  return { catalog, order };
}

export function validateDevelopment(input: unknown, catalogInput: unknown): CharacterDevelopment {
  const { catalog } = validateCatalog(catalogInput);
  const character = characterDevelopmentSchema.parse(input);
  if (character.catalog.id !== catalog.id || character.catalog.revision !== catalog.revision) {
    throw new Error("Character catalog revision mismatch");
  }
  const attributes = new Map(catalog.attributes.map(a => [a.id, a]));
  for (const key of Object.keys(character.investment)) {
    const attribute = attributes.get(key);
    if (!attribute || attribute.kind !== "investible") throw new Error("Invalid investment attribute: " + key);
  }
  for (const key of Object.keys(character.innate)) {
    const attribute = attributes.get(key);
    if (!attribute || attribute.kind !== "investible") throw new Error("Invalid innate attribute: " + key);
  }
  return character;
}

export function validateCapabilities(input: unknown, developmentInput: unknown, catalogInput: unknown): CapabilitySnapshot {
  const { catalog } = validateCatalog(catalogInput);
  const development = validateDevelopment(developmentInput, catalog);
  const snapshot = capabilitySnapshotSchema.parse(input);
  if (snapshot.character.id !== development.id || snapshot.character.revision !== development.revision ||
      snapshot.catalog.id !== catalog.id || snapshot.catalog.revision !== catalog.revision) {
    throw new Error("Capability snapshot revision mismatch");
  }
  const keys = new Set(catalog.attributes.map(a => a.id));
  for (const values of [snapshot.permanent, snapshot.effective]) {
    if (Object.keys(values).length !== keys.size || Object.keys(values).some(key => !keys.has(key))) {
      throw new Error("Capability snapshot must contain exactly the catalog attributes");
    }
  }
  return snapshot;
}
