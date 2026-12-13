/** D27/D87 reference model. No hidden random sampling or universal category effects. */
export type Outcome = 0 | 1 | 2 | 3 | 4;
export interface ModifiedQuantity { readonly base: number; readonly absolute: number; readonly multiplier: number }
export interface ResolutionCalibration {
  readonly thresholds: readonly [number, number, number, number];
  readonly sigma: number;
  readonly boundaryPolicy: "half-open-reference";
}
export type ResolutionRequest =
  | { readonly kind: "impossible"; readonly reason: string }
  | { readonly kind: "automatic"; readonly outcome: Outcome; readonly reason: string }
  | { readonly kind: "positive-ratio"; readonly competence: ModifiedQuantity; readonly difficulty: ModifiedQuantity; readonly calibration: ResolutionCalibration; readonly normalSample: number };
export type ResolutionResult =
  | { readonly kind: "impossible"; readonly reason: string }
  | { readonly kind: "automatic"; readonly outcome: Outcome; readonly reason: string }
  | { readonly kind: "resolved"; readonly outcome: Outcome; readonly mean: number; readonly margin: number };

function finite(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new RangeError("Nonfinite " + label);
  return value;
}
function effective(value: ModifiedQuantity): number {
  if (finite(value.base, "base") <= 0 || finite(value.multiplier, "multiplier") <= 0) throw new RangeError("Zero/nonpositive base or multiplier requires explicit feasibility routing");
  const result = finite((value.base + finite(value.absolute, "absolute modifier")) * value.multiplier, "effective quantity");
  if (result <= 0) throw new RangeError("Nonpositive effective quantity requires explicit feasibility routing");
  return result;
}
function validateCalibration(calibration: ResolutionCalibration): void {
  if (calibration.boundaryPolicy !== "half-open-reference") throw new RangeError("Unresolved threshold boundary policy");
  if (finite(calibration.sigma, "sigma") < 0) throw new RangeError("Negative sigma");
  if (calibration.thresholds.length !== 4 || calibration.thresholds.some((h, i) => !Number.isFinite(h) || (i > 0 && h <= calibration.thresholds[i - 1]!))) {
    throw new RangeError("Expected four increasing finite thresholds");
  }
}
function category(margin: number, thresholds: ResolutionCalibration["thresholds"]): Outcome {
  return thresholds.filter(h => margin >= h).length as Outcome;
}
export function resolutionMean(competence: ModifiedQuantity, difficulty: ModifiedQuantity): number {
  return Math.log(effective(competence)) - Math.log(effective(difficulty));
}
export function resolveAction(request: ResolutionRequest): ResolutionResult {
  if (request.kind === "impossible" || request.kind === "automatic") {
    if (!request.reason.trim()) throw new Error("Explicit branch requires a reason");
    if (request.kind === "automatic" && ![0,1,2,3,4].includes(request.outcome)) throw new RangeError("Invalid automatic category");
    return request;
  }
  if (request.kind !== "positive-ratio") throw new Error("Unknown resolution branch");
  validateCalibration(request.calibration);
  const mean = resolutionMean(request.competence, request.difficulty);
  const margin = finite(mean + request.calibration.sigma * finite(request.normalSample, "normal sample"), "margin");
  return { kind: "resolved", mean, margin, outcome: category(margin, request.calibration.thresholds) };
}

/** Numerical implementation: direct erfc approximation, avoiding 1-CDF for the small tail.
 * Approximation, not an exact or unbounded-tail guarantee. */
function smallTail(x: number): number {
  if (x === 0) return .5;
  if (x === Infinity) return 0;
  const a = x / Math.SQRT2;
  const t = 1 / (1 + .5 * a);
  const polynomial = -1.26551223 + t * (1.00002368 + t * (.37409196 + t * (.09678418 + t * (-.18628806 + t * (.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-.82215223 + t * .17087277))))))));
  return .5 * t * Math.exp(-a*a + polynomial);
}
function lower(z: number): number { return z < 0 ? smallTail(-z) : 1 - smallTail(z); }
function upper(z: number): number { return z >= 0 ? smallTail(z) : 1 - smallTail(-z); }
function interval(a: number, b: number): number {
  if (a >= 0) return Math.max(0, upper(a) - upper(b));
  if (b <= 0) return Math.max(0, lower(b) - lower(a));
  return Math.max(0, 1 - lower(a) - upper(b));
}
export function outcomeProbabilities(competence: ModifiedQuantity, difficulty: ModifiedQuantity, calibration: ResolutionCalibration): readonly number[] {
  validateCalibration(calibration);
  const mean = resolutionMean(competence, difficulty);
  if (calibration.sigma === 0) {
    const result = [0,0,0,0,0];
    result[category(mean, calibration.thresholds)] = 1;
    return result;
  }
  const z = calibration.thresholds.map(h => (h - mean) / calibration.sigma);
  return [lower(z[0]!), interval(z[0]!,z[1]!), interval(z[1]!,z[2]!), interval(z[2]!,z[3]!), upper(z[3]!)];
}
