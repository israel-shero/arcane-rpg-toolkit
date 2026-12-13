import {describe,expect,it} from "vitest";
import {evaluateOperatingPoint,prepareReferenceCast,offDesignMana,type AbilityBridgeInput,type ReferenceCastRequest} from "../src/ability-bridge.js";
import {evaluateAttributes,foundationalCapability,type AttributeModel} from "../src/attributes.js";
import {purchaseInvestment,type PurchasePolicy} from "../src/eligibility.js";
import {roundedXp} from "../src/xp.js";
import {createKernel} from "../src/kernel.js";
import {createCombat} from "../src/combat.js";
import {beginCombatReplay,appendCombatCommand,recordUntil,reexecuteCombat} from "../src/combat-replay.js";
const reference={status:"provisional",references:["D92","D93","D89"],note:"Pinned provisional nominal reference only"};
const synthetic={status:"provisional",references:["D93","R1-001"],note:"Named synthetic build-comparison weights/gains; not approved general mechanics"};
const ref=(id:string)=>({id,revision:1});
const definition={...ref("arc-bolt"),schemaVersion:1,rulesBaseline:"D107",referenceDurationTicks:800000,referenceDamage:25,referenceMana:8,rangeMetres:30,origin:"magic",mechanism:"physical",provenance:reference};
const model=ref("root-reference");
const catalog={...ref("r1-reference-catalog"),schemaVersion:1,rulesBaseline:"D107",models:[{...model,parameters:{},provenance:synthetic}],attributes:["focus","mana-output"].map(id=>({...ref(id),kind:"investible",unit:"normalized",dependencies:[],model,provenance:synthetic}))};
const calibration={...ref("r1-synthetic-calibration"),schemaVersion:1,ability:ref(definition.id),catalog:ref(catalog.id),speed:{base:1,rankGain:.25,dependencies:[{attributeId:"focus",weight:1}],provenance:synthetic},maxPower:{base:50,rankGain:.25,dependencies:[{attributeId:"mana-output",weight:1}],provenance:synthetic},efficiency:{base:1,rankGain:.25,dependencies:[],provenance:synthetic},belowDesignPenalty:.25,aboveDesignPenalty:.5,operatingPointPolicy:"D93-reference-off-design",envelopePolicy:"permanent-and-effective-reference",provenance:synthetic};
const pricing={base:100,scale:5,exponent:2,increment:10};
const pricePolicy:PurchasePolicy={id:"r1-synthetic-ability-pricing",tiePolicy:"reject",rankAuthorizationId:"r1-fixture-rank",discountBasisPoints:0,discountAuthorizationId:"r1-fixture-full-price",accounting:"whole-xp-exact-only"};
const root:AttributeModel=c=>foundationalCapability(c.innate!,c.rank!,{gain:.1,proportional:.02});
const registry=new Map([["root-reference@1",root]]);
function fixture(investment:"speed"|"efficiency"|"maxPower"|"none",conditions:{focus?:number;output?:number}={},focusRank=0){
 const key=investment==="maxPower"?"max-power":investment;
 const character={...ref("character-"+key),schemaVersion:1,catalog:ref(catalog.id),investment:{focus:focusRank},innate:{focus:1,"mana-output":1},xpSpent:roundedXp(focusRank,{...pricing,base:130},"reject")};
 const ranks={speed:0,maxPower:0,efficiency:0};
 let spent=0;
 if(investment!=="none"){
  const p=purchaseInvestment({attributeId:investment,rank:0,availableXp:120,actualXpSpent:0},1,5,pricing,pricePolicy);
  if(p.kind!=="purchased")throw new Error("Synthetic purchase failed");
  ranks[investment]=p.ledger.rank;spent=p.ledger.actualXpSpent;
 }
 const development={...ref("dev-"+key),schemaVersion:1,character:ref(character.id),ability:ref(definition.id),calibration:ref(calibration.id),acquisitionAuthorizationId:"r1-fixture-learned",rankAuthorizationId:pricePolicy.rankAuthorizationId,ranks,actualXpSpent:spent};
 const configuration={...ref("config-"+key),schemaVersion:1,character:ref(character.id),ability:ref(definition.id),development:ref(development.id),calibration:ref(calibration.id),optimalPower:25,optimalMana:8,designAuthorizationId:"D93-fixture-optimum",capacityAuthorizationId:"r1-fixture-baseline-config"};
 const capabilities=evaluateAttributes(catalog,character,registry,(id,v)=>v*(id==="focus"?conditions.focus??1:conditions.output??1));
 return {definition,calibration,development,configuration,catalog,character,capabilities};
}
const request:ReferenceCastRequest={actionId:"cast",actor:"mage",manaPool:"mana",targetHp:"hp",targetDistanceMetres:20,flightTicks:200000,hit:"nominal-hit",hitAuthorizationId:"D92-nominal-hit-fixture",schedulePolicy:"D89-quarter-cost-three-quarter-release"};
function execute(input:AbilityBridgeInput,power:number,req=request){
 const cast=prepareReferenceCast(input,power,req);
 const initial=createCombat(createKernel([{id:"mana",unit:"mana",capacity:100,balance:100},{id:"hp",unit:"health",capacity:100,balance:100}]));
 let r=beginCombatReplay(initial,cast.bindings,{engineVersion:"r1-reference-v1",rulesBaseline:"D107",calibrationId:"D93-reference",contentId:cast.contentHash,policyIds:[req.schedulePolicy,req.hitAuthorizationId,"r1-synthetic-build-comparison"],seed:"reference"});
 r=appendCombatCommand(r,{kind:"start",spec:cast.action});
 r=recordUntil(r,Math.max(cast.action.duration,cast.action.duration*3/4+req.flightTicks),20);
 const state=reexecuteCombat(r,"r1-reference-v1");
 return {cast,state,record:r};
}
describe("R1 D92–93 reference ability bridge",()=>{
 it("reproduces operating-point costs and nominal runtime milestones",()=>{
  expect([12.5,25,50].map(p=>offDesignMana(p,25,8,1,.25,.5))).toEqual([4.5,8,20]);
  const r=execute(fixture("none"),25);
  expect(r.cast.operatingPoint).toMatchObject({durationTicks:800000,mana:8,power:25,rangeMetres:30,permanent:{speed:1,maxPower:50,efficiency:1}});
  expect(r.state.kernel.pools.mana?.balance).toBe(92);expect(r.state.kernel.pools.hp?.balance).toBe(75);
  expect(r.state.kernel.log.filter(e=>e.kind==="cost"||e.kind==="release"||e.kind==="impact").map(e=>[e.kind,e.time])).toEqual([["cost",200000],["release",600000],["impact",800000]]);
 });
 it("compares actual equal-spend specialization using the same world, target, and selected power",()=>{
  const speed=fixture("speed"),efficiency=fixture("efficiency"),power=fixture("maxPower");
  expect([speed,efficiency,power].map(x=>x.development.actualXpSpent)).toEqual([120,120,120]);
  const a=execute(speed,25),b=execute(efficiency,25),c=execute(power,62.5);
  expect(a.cast.action.duration).toBe(640000);expect(b.cast.action.duration).toBe(800000);
  expect(a.state.kernel.pools.mana?.balance).toBe(92);
  expect(b.state.kernel.pools.mana?.balance).toBeCloseTo(93.6,10);
  expect(a.state.kernel.pools.hp?.balance).toBe(75);expect(b.state.kernel.pools.hp?.balance).toBe(75);
  expect(c.cast.operatingPoint.permanent.maxPower).toBe(62.5);
  expect(c.state.kernel.pools.hp?.balance).toBe(37.5);expect(c.cast.operatingPoint.mana).toBe(29);
 });
 it("re-evaluates effective upstream capability without modifying permanent envelope or development",()=>{
  const base=fixture("speed"),buff=fixture("speed",{focus:2,output:2});
  const p=evaluateOperatingPoint(base,25),q=evaluateOperatingPoint(buff,25);
  expect(q.permanent).toEqual(p.permanent);expect(q.effective.speed).toBe(2.5);expect(q.durationTicks).toBe(320000);
  expect(q.effective.maxPower).toBe(100);expect(q.permanent.maxPower).toBe(50);
  expect(buff.development).toEqual(base.development);
  expect(()=>evaluateOperatingPoint({...buff,configuration:{...buff.configuration,optimalPower:60}},25)).toThrow(/permanent power envelope/);
  expect(()=>evaluateOperatingPoint(buff,60)).toThrow(/reference envelope/);
  const weaker=fixture("none",{output:.5});expect(()=>evaluateOperatingPoint(weaker,30)).toThrow(/reference envelope/);
  const developed=fixture("none",{},10);
  expect(evaluateOperatingPoint(developed,25).durationTicks).toBe(400000);
 });
 it("rejects stale revisions and unresolved hit/clock assumptions; a miss still pays",()=>{
  const f=fixture("none");
  expect(()=>evaluateOperatingPoint({...f,configuration:{...f.configuration,development:{...f.configuration.development,revision:2}}},25)).toThrow(/revision mismatch/);
  expect(()=>evaluateOperatingPoint(f,51)).toThrow(/reference envelope/);
  expect(()=>prepareReferenceCast(f,25,{...request,hitAuthorizationId:""})).toThrow(/authorization/);
  expect(()=>prepareReferenceCast(f,25,{...request,targetDistanceMetres:31})).toThrow(/range/);
  expect(()=>prepareReferenceCast(f,25,{...request,flightTicks:.5})).toThrow(/microsecond/);
  const miss=execute(f,25,{...request,hit:"miss",hitAuthorizationId:"r1-fixture-miss"});
  expect(miss.state.kernel.pools.mana?.balance).toBe(92);expect(miss.state.kernel.pools.hp?.balance).toBe(100);
  expect(miss.state.receipts).toHaveLength(0);
 });
});
