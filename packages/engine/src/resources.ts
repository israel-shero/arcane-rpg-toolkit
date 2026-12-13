/** D88 representative fixed-rate resource accounting. Rates are pool units per second.
 * No same-time allocation, capacity-change rule, HP damage or exceptional overdraw is implied. */
export interface ResourcePool {
  readonly id: string;
  readonly unit: string;
  readonly capacity: number;
  readonly balance: number;
}
export interface ResourceRates { readonly recoveryPerSecond: number; readonly expenditurePerSecond: number }
export type ResourceAdvance =
  | { readonly kind: "advanced" | "depleted"; readonly pool: ResourcePool; readonly elapsedSeconds: number; readonly recovered: number; readonly spent: number; readonly wastedRecovery: number }
  | { readonly kind: "unresolved"; readonly pool: ResourcePool; readonly reason: string };
export type DebitResult =
  | { readonly kind: "paid"; readonly pool: ResourcePool; readonly spent: number }
  | { readonly kind: "unaffordable"; readonly pool: ResourcePool; readonly requested: number; readonly deficit: number };

function nonnegative(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0) throw new RangeError("Expected finite nonnegative " + name);
  return value;
}
function validate(pool: ResourcePool): void {
  if (!pool.id.trim() || !pool.unit.trim()) throw new Error("Resource requires ID and unit");
  nonnegative(pool.capacity,"capacity");
  nonnegative(pool.balance,"balance");
  if (pool.balance > pool.capacity) throw new RangeError("Balance exceeds capacity; unresolved capacity transition");
}
export function debitResource(pool: ResourcePool, amount: number): DebitResult {
  validate(pool);
  nonnegative(amount,"debit");
  if (amount > pool.balance) return { kind: "unaffordable", pool: {...pool}, requested: amount, deficit: amount-pool.balance };
  return { kind: "paid", pool: {...pool,balance:pool.balance-amount}, spent: amount };
}
export function recoverResource(pool: ResourcePool, amount: number): {readonly pool: ResourcePool; readonly recovered: number; readonly wastedRecovery: number} {
  validate(pool);
  nonnegative(amount,"recovery");
  const recovered = Math.min(pool.capacity-pool.balance,amount);
  return { pool:{...pool,balance:pool.balance+recovered}, recovered, wastedRecovery:amount-recovered };
}
export function advanceResource(pool: ResourcePool, rates: ResourceRates, durationSeconds: number): ResourceAdvance {
  validate(pool);
  const g = nonnegative(rates.recoveryPerSecond,"recovery rate");
  const u = nonnegative(rates.expenditurePerSecond,"expenditure rate");
  const duration = nonnegative(durationSeconds,"duration");
  const net = g-u;
  if (duration > 0 && pool.balance === 0 && u > 0 && net >= 0) {
    return { kind:"unresolved", pool:{...pool}, reason:"D88: simultaneous funding at zero balance requires resource-specific policy" };
  }
  const crossing = net < 0 ? pool.balance / -net : Infinity;
  const depleted = net < 0 && crossing <= duration;
  const elapsedSeconds = depleted ? crossing : duration;
  const spent = nonnegative(u*elapsedSeconds,"gross expenditure");
  const grossRecovery = nonnegative(g*elapsedSeconds,"gross recovery");
  const netChange = net*elapsedSeconds;
  if (!Number.isFinite(netChange)) throw new RangeError("Resource change exceeds numeric domain");
  const wastedRecovery = netChange > 0 ? Math.max(0,netChange-(pool.capacity-pool.balance)) : 0;
  const balance = depleted ? 0 : Math.min(pool.capacity,Math.max(0,pool.balance+netChange));
  return { kind: depleted ? "depleted" : "advanced", pool: {...pool,balance}, elapsedSeconds, recovered:grossRecovery-wastedRecovery, spent,wastedRecovery };
}
