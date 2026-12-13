import { describe, expect, it } from "vitest";
import { evaluateAttributes, foundationalCapability, combatExperience, threatDetection, type AttributeModel, type AttributeEvaluationContext, type DetectionCalibration } from "../src/attributes.js";
import { permanentDetectionCeiling, purchaseInvestment, remainingAp, type PurchasePolicy } from "../src/eligibility.js";
import { resolveAction, outcomeProbabilities, type ResolutionCalibration } from "../src/resolution.js";
import { debitResource, advanceResource, type ResourcePool } from "../src/resources.js";

const provenance = { status:"provisional", references:["D74"], note:"D107 pinned numerical reference; not a final gameplay coefficient" };
const q = (value:number) => ({value,unit:"normalized",provenance});
const root = {id:"hybrid-root",revision:1};
const domain = {id:"combat-domain",revision:1};
const roots = ["perception","focus","wit","universal-experience"];
const catalog = {
  schemaVersion:1,id:"m1-reference",revision:1,rulesBaseline:"D107",
  models:[{...root,parameters:{gain:q(.1),proportional:q(.02)},provenance},{...domain,parameters:{gain:q(.2),proportional:q(.02),transfer:q(.15)},provenance}],
  attributes:[...roots.map(id=>({id,revision:1,unit:"normalized",dependencies:[],model:root,kind:"investible",provenance})),
    {id:"combat-experience",revision:1,unit:"normalized",dependencies:["universal-experience"],model:domain,kind:"investible",provenance}],
};
const development={schemaVersion:1,id:"m1-character",revision:1,catalog:{id:catalog.id,revision:1},investment:{},innate:Object.fromEntries([...roots,"combat-experience"].map(id=>[id,1])),xpSpent:0};
function param(context:AttributeEvaluationContext,key:string):number {
  const p=context.model.parameters[key];
  if(!p) throw new Error("Missing parameter "+key);
  return p.value;
}
function value(values:Readonly<Record<string,number>>,key:string):number {
  const v=values[key];
  if(v===undefined) throw new Error("Missing reference value "+key);
  return v;
}
const hybrid: AttributeModel = context=>foundationalCapability(context.innate!,context.rank!,{gain:param(context,"gain"),proportional:param(context,"proportional")});
const experience: AttributeModel = context=>combatExperience(context.innate!,context.rank!,value(context.dependencies,"universal-experience"),{gain:param(context,"gain"),proportional:param(context,"proportional"),transfer:param(context,"transfer")});
const registry=new Map([["hybrid-root@1",hybrid],["combat-domain@1",experience]]);
const detection:DetectionCalibration={sensitivityWeights:[.5,.25,.1,.15],rateWeights:[.15,.25,.4,.2],sensitivityGain:.2,rateGain:.15,referenceLatencyMs:250};
const resolution:ResolutionCalibration={thresholds:[-.6,-.2,.2,.6],sigma:.25,boundaryPolicy:"half-open-reference"};
const policy:PurchasePolicy={id:"m1-fixture-price",tiePolicy:"reject",rankAuthorizationId:"m1-fixture-rank",discountBasisPoints:0,discountAuthorizationId:"m1-fixture-full-price",accounting:"whole-xp-exact-only"};
const input = (values:Readonly<Record<string,number>>)=>({perception:value(values,"perception"),focus:value(values,"focus"),wit:value(values,"wit"),experience:value(values,"combat-experience")});
describe("D107 M1 cross-subsystem reference acceptance",()=>{
  it("validates definitions, evaluates capabilities, prices investment, and preserves eligibility independently of temporary performance",()=>{
    const snapshot=evaluateAttributes(catalog,development,registry,(id,v)=>id==="perception"?v*2:v);
    const permanent=input(snapshot.permanent), effective=input(snapshot.effective);
    const ceiling=permanentDetectionCeiling(permanent,detection,10);
    expect(ceiling).toBeCloseTo(10,10);
    expect(permanentDetectionCeiling(effective,detection,10)).toBeGreaterThan(ceiling);
    const ledger={attributeId:"threat-detection",rank:0,availableXp:10000,actualXpSpent:0};
    expect(purchaseInvestment(ledger,11,ceiling,{base:100,scale:5,exponent:2,increment:10},policy).kind).toBe("ineligible");
    const result=purchaseInvestment(ledger,5,ceiling,{base:100,scale:5,exponent:2,increment:10},policy);
    if(result.kind!=="purchased") throw new Error("Expected reference purchase");
    expect(result.ledger).toMatchObject({rank:5,availableXp:8830,actualXpSpent:1170});
    const p=threatDetection(permanent,result.ledger.rank,detection);
    const e=threatDetection(effective,result.ledger.rank,detection);
    expect(p.sensitivity).toBeCloseTo(2,10);
    expect(p.latencyMs).toBeCloseTo(142.857142857,7);
    expect(e.sensitivity).toBeGreaterThan(p.sensitivity);
    expect(e.latencyMs).toBeLessThan(p.latencyMs);
    expect(remainingAp(10,[{id:"illustrative-species-package",cost:-2,adjudicationId:"D97-fixture-only"}])).toBe(12);
  });
  it("reproduces independent resolution and resource fixtures without inventing a link between them",()=>{
    const quantity={base:1,absolute:0,multiplier:1};
    const probabilities=outcomeProbabilities(quantity,quantity,resolution);
    expect(probabilities[2]).toBeCloseTo(.5762892028,6);
    expect(resolveAction({kind:"positive-ratio",competence:quantity,difficulty:quantity,calibration:resolution,normalSample:0})).toMatchObject({kind:"resolved",outcome:2});
    let stamina:ResourcePool={id:"stamina",unit:"stamina",capacity:100,balance:100};
    let total=0;
    for(let i=0;i<9;i++){
      const debit=debitResource(stamina,20);
      if(debit.kind!=="paid") throw new Error("Fixture debit failed");
      total+=debit.spent;
      if(i===8) expect(debit.pool.balance).toBe(0);
      const recovery=advanceResource(debit.pool,{recoveryPerSecond:1,expenditurePerSecond:0},10);
      if(recovery.kind!=="advanced") throw new Error("Fixture recovery failed");
      stamina=recovery.pool;
    }
    expect(total).toBe(180);
    expect(stamina.balance).toBe(10);
  });
});
