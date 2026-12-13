/** D61/D70/D74: representative attribute models. Calibration is explicit, not global. */
import { validateDevelopment, validateCatalog } from "../../schemas/src/foundations.js";
import type { Catalog, CharacterDevelopment, CapabilitySnapshot } from "../../schemas/src/foundations.js";

function finite(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new RangeError("Nonfinite " + label);
  return value;
}
function nonnegative(value: number, label: string): number {
  if (finite(value, label) < 0) throw new RangeError("Negative " + label);
  return value;
}
function positive(value: number, label: string): number {
  if (finite(value, label) <= 0) throw new RangeError("Nonpositive " + label + "; unresolved zero-domain behavior");
  return value;
}
export interface DevelopmentCalibration { readonly gain: number; readonly proportional: number }
export function foundationalCapability(innate: number, rank: number, calibration: DevelopmentCalibration): number {
  nonnegative(innate, "innate capability");
  nonnegative(rank, "rank");
  nonnegative(calibration.gain, "gain");
  const e = nonnegative(calibration.proportional, "proportional component");
  if (e > 1) throw new RangeError("Proportional component outside supported reference domain");
  return finite(innate + calibration.gain * rank * (1 - e + e * innate), "developed capability");
}
export function combatExperience(innate: number, rank: number, universal: number, calibration: DevelopmentCalibration & { readonly transfer: number }): number {
  nonnegative(universal, "universal experience");
  nonnegative(calibration.transfer, "transfer");
  return Math.max(0, finite(foundationalCapability(innate, rank, calibration) + calibration.transfer * (universal - 1), "combat experience"));
}
export interface DetectionInputs { readonly perception: number; readonly focus: number; readonly wit: number; readonly experience: number }
export interface DetectionCalibration {
  readonly sensitivityWeights: readonly [number, number, number, number];
  readonly rateWeights: readonly [number, number, number, number];
  readonly sensitivityGain: number;
  readonly rateGain: number;
  readonly referenceLatencyMs: number;
}
export interface DetectionOutputs {
  readonly uninvestedSensitivity: number; readonly uninvestedRate: number;
  readonly sensitivity: number; readonly rate: number; readonly latencyMs: number;
}
export function threatDetection(inputs: DetectionInputs, rank: number, calibration: DetectionCalibration): DetectionOutputs {
  nonnegative(rank, "detection rank");
  const values = [positive(inputs.perception, "perception"), positive(inputs.focus, "focus"), positive(inputs.wit, "wit"), (1 + nonnegative(inputs.experience, "experience")) / 2] as const;
  function weighted(weights: readonly [number, number, number, number]): number {
    const sum = weights.reduce((total, weight, i) => total + nonnegative(weight, "weight") * Math.log(values[i]!), 0);
    return positive(Math.exp(sum), "uninvested output");
  }
  const uninvestedSensitivity = weighted(calibration.sensitivityWeights);
  const uninvestedRate = weighted(calibration.rateWeights);
  const sensitivity = positive(uninvestedSensitivity * (1 + nonnegative(calibration.sensitivityGain, "sensitivity gain") * rank), "sensitivity");
  const rate = positive(uninvestedRate * (1 + nonnegative(calibration.rateGain, "rate gain") * rank), "rate");
  return { uninvestedSensitivity, uninvestedRate, sensitivity, rate, latencyMs: positive(positive(calibration.referenceLatencyMs, "reference latency") / rate, "latency") };
}

/** Registry is application code, not an executable rules language. Only declared dependencies are supplied. */
export interface AttributeEvaluationContext {
  readonly definition: Catalog["attributes"][number];
  readonly model: Catalog["models"][number];
  readonly dependencies: Readonly<Record<string, number>>;
  readonly innate: number | undefined;
  readonly rank: number | undefined;
}
export type AttributeModel = (context: AttributeEvaluationContext) => number;
export type AttributeRegistry = ReadonlyMap<string, AttributeModel>;
/** Temporary modifier placement is explicit: output adjustment after its node function, before downstream use.
 * D61 modifier stacking beyond this representative policy remains open. */
export type OutputAdjustment = (id: string, unmodified: number) => number;
export function evaluateAttributes(
  catalogInput: unknown,
  characterInput: unknown,
  registry: AttributeRegistry,
  effectiveAdjustment: OutputAdjustment,
): CapabilitySnapshot {
  const { catalog, order } = validateCatalog(catalogInput);
  const character: CharacterDevelopment = validateDevelopment(characterInput, catalog);
  const definitions = new Map(catalog.attributes.map(a => [a.id, a]));
  const models = new Map(catalog.models.map(m => [m.id + "@" + m.revision, m]));
  function evaluate(adjust: OutputAdjustment): Record<string, number> {
    const computed = new Map<string, number>();
    for (const id of order) {
      const definition = definitions.get(id);
      if (!definition) throw new Error("Missing validated attribute");
      const key = definition.model.id + "@" + definition.model.revision;
      const model = models.get(key);
      const fn = registry.get(key);
      if (!model || !fn) throw new Error("Unimplemented attribute model " + key);
      const dependencies = Object.fromEntries(definition.dependencies.map(dep => {
        const value = computed.get(dep);
        if (value === undefined) throw new Error("Dependency not evaluated: " + dep);
        return [dep, value];
      }));
      const rank = definition.kind === "investible" ? (character.investment[id] ?? 0) : undefined;
      const innate = definition.kind === "investible" ? character.innate[id] : undefined;
      const value = finite(fn({ definition, model, dependencies, rank, innate }), id);
      computed.set(id, finite(adjust(id, value), id + " adjusted"));
    }
    return Object.fromEntries(computed);
  }
  return {
    character: { id: character.id, revision: character.revision },
    catalog: { id: catalog.id, revision: catalog.revision },
    permanent: evaluate((_id, value) => value),
    effective: evaluate(effectiveAdjustment),
  };
}
