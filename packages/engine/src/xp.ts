/** D73: cumulative pricing; all calibration parameters remain provisional. */
export interface XpPricing {
  readonly base: number;
  readonly scale: number;
  readonly exponent: number;
  readonly increment: number;
}
export type TiePolicy = "reject" | "half-up" | "half-even";

function validate(rank: number, pricing: XpPricing): void {
  if (!Number.isFinite(rank) || rank < 0 || ![pricing.base, pricing.scale, pricing.exponent, pricing.increment].every(v => Number.isFinite(v) && v > 0)) {
    throw new RangeError("D73 requires a nonnegative finite rank and positive finite pricing parameters");
  }
}
function validatePolicy(policy: TiePolicy): void {
  if (policy !== "reject" && policy !== "half-up" && policy !== "half-even") throw new RangeError("Unknown D73 tie policy");
}

export function cumulativeXp(rank: number, pricing: XpPricing): number {
  validate(rank, pricing);
  const { base, scale, exponent } = pricing;
  if (rank === 0) return 0;
  const power = (exponent + 1) * Math.log1p(rank / scale);
  const value = (base / (exponent + 1)) * (scale * Math.expm1(power));
  if (!Number.isFinite(value)) throw new RangeError("Cumulative XP exceeds supported numeric domain");
  return value;
}

interface Rational { n: bigint; d: bigint }
/** Implementation convention: interpret finite JS numbers by their canonical decimal representation. */
function decimal(value: number): Rational {
  const [mantissa, exp] = value.toString().split("e");
  if (mantissa === undefined) throw new RangeError("Invalid decimal");
  const decimals = mantissa.split(".")[1]?.length ?? 0;
  const shift = Number(exp ?? "0") - decimals;
  const digits = BigInt(mantissa.replace(".", ""));
  return shift >= 0 ? { n: digits * 10n ** BigInt(shift), d: 1n } : { n: digits, d: 10n ** BigInt(-shift) };
}

/** Exact rational denomination calculation for integer exponents 1–16. */
function exactUnits(rank: number, pricing: XpPricing, policy: TiePolicy): number {
  const b = decimal(pricing.base), a = decimal(pricing.scale), r = decimal(rank), h = decimal(pricing.increment);
  const p = BigInt(pricing.exponent + 1);
  const ratioD = r.d * a.n;
  const ratioN = ratioD + r.n * a.d;
  const powD = ratioD ** p, powN = ratioN ** p;
  const numerator = b.n * a.n * (powN - powD) * h.d;
  const denominator = b.d * a.d * p * powD * h.n;
  let lower = numerator / denominator;
  const twiceRemainder = 2n * (numerator % denominator);
  if (twiceRemainder === denominator) {
    if (policy === "reject") throw new RangeError("Unresolved D73 rounding tie; supply an authorized experimental policy");
    if (policy === "half-up" || lower % 2n !== 0n) lower += 1n;
  } else if (twiceRemainder > denominator) lower += 1n;
  if (lower > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("XP denomination count exceeds safe numeric range");
  return Number(lower);
}

/** Use integer denomination counts for ledgers; never sum floating currency amounts. */
export function roundedXpUnits(rank: number, pricing: XpPricing, tiePolicy: TiePolicy): number {
  validate(rank, pricing);
  validatePolicy(tiePolicy);
  if (Number.isInteger(pricing.exponent) && pricing.exponent <= 16) return exactUnits(rank, pricing, tiePolicy);
  const units = cumulativeXp(rank, pricing) / pricing.increment;
  if (!Number.isFinite(units) || units >= Number.MAX_SAFE_INTEGER) throw new RangeError("XP rounding exceeds safe numeric range");
  const fraction = units - Math.floor(units);
  const tolerance = 32 * Number.EPSILON * Math.max(1, units);
  // Approximate noninteger powers cannot establish whether a near tie is mathematically exact.
  if (Math.abs(fraction - 0.5) <= tolerance) throw new RangeError("Unresolved D73 rounding tie or unsupported precision");
  const rounded = Math.round(units);
  if (!Number.isSafeInteger(rounded)) throw new RangeError("XP denomination count exceeds safe numeric range");
  return rounded;
}
function amount(units: number, increment: number): number {
  const value = units * increment;
  if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) throw new RangeError("Rounded XP exceeds safe numeric range");
  return value;
}
export function roundedXp(rank: number, pricing: XpPricing, tiePolicy: TiePolicy): number {
  return amount(roundedXpUnits(rank, pricing, tiePolicy), pricing.increment);
}
export function upgradeXpUnits(oldRank: number, newRank: number, pricing: XpPricing, tiePolicy: TiePolicy): number {
  if (newRank < oldRank) throw new RangeError("Upgrade cannot decrease rank; retraining is a separate mechanic");
  return roundedXpUnits(newRank, pricing, tiePolicy) - roundedXpUnits(oldRank, pricing, tiePolicy);
}
/** Numeric display/convenience amount; use denomination counts for exact fixed-price accounting. */
export function upgradeXp(oldRank: number, newRank: number, pricing: XpPricing, tiePolicy: TiePolicy): number {
  return amount(upgradeXpUnits(oldRank, newRank, pricing, tiePolicy), pricing.increment);
}
