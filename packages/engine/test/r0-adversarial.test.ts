import {describe,expect,it} from "vitest";
import {createKernel,startAction,advanceKernel} from "../src/kernel.js";
import {createCombat,advanceCombat,type CombatBinding} from "../src/combat.js";
import {planMovement,positionFromKernel} from "../src/spatial.js";
import {awardObjective,type RewardLedger,type Accomplishment} from "../src/noncombat.js";
const pool=(id:string)=>({id,unit:"points",capacity:100,balance:100});
describe("R0 adversarial regression contracts",()=>{
 it("D95: declared but never deployed defense must not prevent a valid incoming attack",()=>{
  const s=createCombat(startAction(createKernel([pool("hp"),pool("mana")]),{id:"bolt",actor:"mage",duration:800000,milestones:[]}));
  const bindings:CombatBinding[]=[
   {actionId:"defend",eventKind:"complete",effect:{id:"activate",kind:"activate",barrier:{id:"shield",targetHp:"hp",manaPool:"mana",integrity:30,duration:3000000,maintenancePerSecond:1,loadPerDamage:.1}}},
   {actionId:"bolt",eventKind:"complete",effect:{id:"hit",kind:"attack",targetHp:"hp",components:[{amount:25,origin:"magic",mechanism:"physical"}],interception:{barrierId:"shield",covered:true,resistanceSufficient:true}}}
  ];
  const r=advanceCombat(s,800000,bindings);
  expect(r.kind).toBe("advanced");expect(r.state.kernel.pools.hp?.balance).toBe(75);
  expect(r.state.receipts.find(x=>x.effectId==="hit")?.prevented).toBe(0);
 });
 it("D95: genuinely unknown barrier reference remains unresolved",()=>{
  const s=createCombat(startAction(createKernel([pool("hp")]),{id:"bolt",actor:"mage",duration:800000,milestones:[]}));
  const bindings:CombatBinding[]=[{actionId:"bolt",eventKind:"complete",effect:{id:"hit",kind:"attack",targetHp:"hp",components:[{amount:25,origin:"magic",mechanism:"physical"}],interception:{barrierId:"typo",covered:true,resistanceSufficient:true}}}];
  const r=advanceCombat(s,800000,bindings);expect(r.kind).toBe("stopped");expect(r.state.kernel.pools.hp?.balance).toBe(100);
 });
 it("D90/D103: rejects movement plan attached to a different action spec",()=>{
  const plan=planMovement("move","a",{x:0,y:0,z:0},[{to:{x:1,y:0,z:0},speedMetresPerSecond:1}]);
  const s=startAction(createKernel(),{...plan.action,milestones:[{id:"unrelated",at:500000,kind:"effect"}]});
  const r=advanceKernel(s,250000);
  expect(()=>positionFromKernel(plan,r.state)).toThrow(/mismatch/);
 });
 it("D40: rejects malformed existing reward receipts with duplicated recipients",()=>{
  const obj={id:"rescue",intrinsicXp:100,rewardPolicyId:"fixture"};
  const accomplishment:Accomplishment={encounterId:"ruin",objectiveId:"rescue",outcome:"achieved",participants:["a","b"],adjudicationId:"approved"};
  const valid=awardObjective({balances:{},receipts:[]},obj,accomplishment);
  const malformed:RewardLedger={balances:valid.balances,receipts:[valid.receipts[0]!,valid.receipts[0]!]};
  expect(()=>awardObjective(malformed,obj,accomplishment)).toThrow(/Conflicting/);
 });
});
