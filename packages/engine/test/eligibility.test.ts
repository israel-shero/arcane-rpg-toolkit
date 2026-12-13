import { describe, expect, it } from "vitest";
import { permanentDetectionCeiling, remainingAp, purchaseInvestment, referencePurchasingPower, type PurchasePolicy } from "../src/eligibility.js";
import type { DetectionCalibration } from "../src/attributes.js";
const calibration: DetectionCalibration = {sensitivityWeights:[.5,.25,.1,.15],rateWeights:[.15,.25,.4,.2],sensitivityGain:.2,rateGain:.15,referenceLatencyMs:250};
const pricing={base:100,scale:5,exponent:2,increment:10};
const policy: PurchasePolicy={id:"test-full",tiePolicy:"reject",rankAuthorizationId:"test-only-rank",discountBasisPoints:0,discountAuthorizationId:"test-full-price",accounting:"whole-xp-exact-only"};
const initial={attributeId:"threat-detection",rank:0,availableXp:10000,actualXpSpent:0};
describe("D62/D72 permanent eligibility",()=>{
  it("uses uninvested permanent inputs only",()=>{
    for(const g of [.5,1,2,4]) expect(permanentDetectionCeiling({perception:g,focus:g,wit:g,experience:2*g-1},calibration,10)).toBeCloseTo(10*g,10);
    const permanent=permanentDetectionCeiling({perception:1,focus:1,wit:1,experience:1},calibration,10);
    const effective=permanentDetectionCeiling({perception:2,focus:2,wit:2,experience:3},calibration,10);
    expect(effective).toBeCloseTo(20,10);
    expect(purchaseInvestment(initial,15,permanent,pricing,policy).kind).toBe("ineligible");
  });
});
describe("D96/D97 approved creation accounting",()=>{
  it("supports signed adjudicated costs but not automatic drawbacks",()=>{
    const cost=(value:number)=>({id:"species",cost:value,adjudicationId:"test-only"});
    expect([0,3,2,-2].map(v=>remainingAp(10,[cost(v)]))).toEqual([10,7,8,12]);
    expect(()=>remainingAp(10,[{...cost(-2),adjudicationId:""}])).toThrow(/approval/);
    expect(()=>remainingAp(10,[cost(3),cost(3)])).toThrow(/Duplicate/);
    expect(()=>remainingAp(10,[cost(11)])).toThrow(/Unaffordable/);
    expect(referencePurchasingPower(10000,.2)).toBe(12500);
  });
  it("retains historical spend instead of retroactively repricing",()=>{
    const first=purchaseInvestment(initial,5,10,pricing,policy);
    if(first.kind!=="purchased") throw new Error("fixture first purchase failed");
    expect(first.receipt.actualXp).toBe(1170);
    const second=purchaseInvestment(first.ledger,6,10,pricing,{...policy,id:"test-discount",discountBasisPoints:2000,discountAuthorizationId:"test-only-20-percent"});
    expect(second).toMatchObject({kind:"purchased",ledger:{rank:6,actualXpSpent:1522,availableXp:8478},receipt:{referenceXp:440,actualXp:352,policyId:"test-discount"}});
    expect(initial.actualXpSpent).toBe(0);
  });
  it("stops unresolved zero costs, fractional paid XP and unaffordable purchases",()=>{
    expect(purchaseInvestment(initial,.001,10,pricing,policy).kind).toBe("unresolved");
    expect(purchaseInvestment(initial,1,10,pricing,{...policy,discountBasisPoints:1}).kind).toBe("unresolved");
    expect(purchaseInvestment({...initial,availableXp:1},1,10,pricing,policy)).toMatchObject({kind:"unaffordable",ledger:{rank:0,availableXp:1}});
    expect(purchaseInvestment(initial,1,10,pricing,{...policy,rankAuthorizationId:""}).kind).toBe("unresolved");
  });
});
