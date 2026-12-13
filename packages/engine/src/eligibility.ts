/** D07/D62/D72: eligibility uses permanent inputs, independently of affordability. */
import { threatDetection, type DetectionInputs, type DetectionCalibration } from "./attributes.js";
import { upgradeXpUnits, type XpPricing, type TiePolicy } from "./xp.js";

function nonnegative(value: number, name: string): number {
  if (!Number.isFinite(value) || value < 0) throw new RangeError("Expected finite nonnegative " + name);
  return value;
}
function integer(value: number, name: string): number {
  if (!Number.isSafeInteger(value)) throw new RangeError("Unsupported integer accounting domain: " + name);
  return value;
}
function positiveInteger(value: number, name: string): number {
  if (integer(value,name) <= 0) throw new RangeError("Expected positive " + name);
  return value;
}
export function permanentDetectionCeiling(permanent: DetectionInputs, calibration: DetectionCalibration, referenceCeiling: number): number {
  nonnegative(referenceCeiling,"reference ceiling");
  const outputs=threatDetection(permanent,0,calibration);
  const result=referenceCeiling * Math.sqrt(outputs.uninvestedSensitivity) * Math.sqrt(outputs.uninvestedRate);
  return nonnegative(result,"permanent ceiling");
}

/** D96/97: pre-adjudicated signed AP costs only; integer AP is the supported reference accounting domain, not a universal trait rule. */
export interface ApprovedApCost { readonly id: string; readonly cost: number; readonly adjudicationId: string }
export function remainingAp(total: number, costs: readonly ApprovedApCost[]): number {
  integer(nonnegative(total,"AP budget"),"AP budget");
  const seen=new Set<string>();
  let remaining=BigInt(total);
  for(const item of costs) {
    if(!item.id.trim() || !item.adjudicationId.trim()) throw new Error("AP cost requires identity and adjudicated approval");
    if(seen.has(item.id)) throw new Error("Duplicate AP cost: "+item.id);
    seen.add(item.id);
    remaining-=BigInt(integer(item.cost,"AP cost"));
  }
  if(remaining<0n) throw new RangeError("Unaffordable AP allocation");
  if(remaining>BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("AP balance exceeds supported accounting domain");
  return Number(remaining);
}

/** Exact-only illustrative discount policy; eligibility and stacking are adjudicated outside this ledger.
 * Fractional actual XP and discounts not exactly representable in whole XP stop. */
export interface PurchasePolicy {
  readonly id: string;
  readonly tiePolicy: TiePolicy;
  readonly rankAuthorizationId: string;
  readonly discountBasisPoints: number;
  readonly discountAuthorizationId: string;
  readonly accounting: "whole-xp-exact-only";
}
export interface InvestmentLedger {
  readonly attributeId: string;
  readonly rank: number;
  readonly availableXp: number;
  readonly actualXpSpent: number;
}
export interface PurchaseReceipt {
  readonly attributeId: string;
  readonly oldRank: number;
  readonly newRank: number;
  readonly referenceXp: number;
  readonly actualXp: number;
  readonly policyId: string;
  readonly rankAuthorizationId: string;
  readonly discountAuthorizationId: string;
}
export type PurchaseResult =
  | { readonly kind: "purchased"; readonly ledger: InvestmentLedger; readonly receipt: PurchaseReceipt }
  | { readonly kind: "ineligible" | "unaffordable" | "unresolved"; readonly ledger: InvestmentLedger; readonly reason: string };
export function purchaseInvestment(
  ledger: InvestmentLedger, targetRank: number, permanentCeiling: number,
  pricing: XpPricing, policy: PurchasePolicy,
): PurchaseResult {
  if(!ledger.attributeId.trim()) throw new Error("Attribute identity required");
  nonnegative(ledger.rank,"current rank");
  nonnegative(targetRank,"target rank");
  nonnegative(permanentCeiling,"permanent ceiling");
  integer(nonnegative(ledger.availableXp,"available XP"),"available XP");
  integer(nonnegative(ledger.actualXpSpent,"actual XP spent"),"actual XP spent");
  if(targetRank<=ledger.rank) throw new RangeError("Purchase must increase rank");
  if(targetRank>permanentCeiling) return {kind:"ineligible",ledger:{...ledger},reason:"Permanent ceiling exceeded"};
  if(!policy.id.trim() || !policy.rankAuthorizationId.trim() || !policy.discountAuthorizationId.trim() || policy.accounting!=="whole-xp-exact-only") {
    return {kind:"unresolved",ledger:{...ledger},reason:"Explicit rank, price and discount authorization required"};
  }
  const discount=integer(nonnegative(policy.discountBasisPoints,"discount"),"discount basis points");
  if(discount>=10000) return {kind:"unresolved",ledger:{...ledger},reason:"Free/negative price policy not established"};
  const increment=positiveInteger(pricing.increment,"reference XP increment");
  const referenceUnits=upgradeXpUnits(ledger.rank,targetRank,pricing,policy.tiePolicy);
  const reference=BigInt(referenceUnits)*BigInt(increment);
  const actualNumerator=reference*BigInt(10000-discount);
  if(reference===0n || actualNumerator%10000n!==0n) return {kind:"unresolved",ledger:{...ledger},reason:"Zero-cost or fractional paid XP requires an explicit policy"};
  const actual=actualNumerator/10000n;
  if(reference>BigInt(Number.MAX_SAFE_INTEGER) || actual>BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError("Price exceeds accounting domain");
  const referenceXp=Number(reference), actualXp=Number(actual);
  if(actualXp>ledger.availableXp) return {kind:"unaffordable",ledger:{...ledger},reason:"Insufficient available XP"};
  const actualXpSpent=integer(ledger.actualXpSpent+actualXp,"historical XP spent");
  return {
    kind:"purchased",
    ledger:{...ledger,rank:targetRank,availableXp:ledger.availableXp-actualXp,actualXpSpent},
    receipt:{attributeId:ledger.attributeId,oldRank:ledger.rank,newRank:targetRank,referenceXp,actualXp,policyId:policy.id,rankAuthorizationId:policy.rankAuthorizationId,discountAuthorizationId:policy.discountAuthorizationId},
  };
}
/** D97 ideal equivalent reference-price purchasing power; not a capability prediction. */
export function referencePurchasingPower(actualXp: number, discount: number): number {
  nonnegative(actualXp,"actual XP");
  nonnegative(discount,"discount");
  if(discount>=1) throw new RangeError("Discount outside reference positive-price domain");
  return nonnegative(actualXp/(1-discount),"reference purchasing power");
}
