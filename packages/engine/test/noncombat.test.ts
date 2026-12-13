import {describe,expect,it} from "vitest";
import {remainingHours,planWork,workFromKernel,applyTaskAttempt,assessTiming,awardObjective,type WorkState,type Accomplishment} from "../src/noncombat.js";
import {createKernel,startAction,advanceKernel,interruptAction,cancelAction,type KernelState} from "../src/kernel.js";
const h=(n:number)=>n*3.6e9;
const work:WorkState={id:"training",required:100,completed:30,unit:"work"};
const pool={id:"stamina",unit:"points",capacity:100,balance:10};
function until(s:KernelState,t:number):KernelState{for(let i=0;i<30;i++){const r=advanceKernel(s,t);if(r.kind!=="advanced")throw new Error(r.reason);s=r.state;if(s.time===t)return s;}throw new Error("step limit");}
describe("D98/D99 reference progress and objectives",()=>{
 it("reproduces work timing and retains progress through suspension and downtime",()=>{
  expect(remainingHours(work,10,1)).toBe(7);expect(remainingHours(work,10,.5)).toBe(14);
  const plan=planWork("train","a",work,10,1,h(7));
  let s=until(startAction(createKernel(),plan.action),h(2));
  expect(workFromKernel(plan,s).completed).toBe(50);
  s=interruptAction(s,{id:"break",actor:"a",duration:h(1),milestones:[]});
  s=until(s,h(3));expect(workFromKernel(plan,s).completed).toBe(50);
  s=until(s,h(4));s=cancelAction(s,"a");
  const retained=workFromKernel(plan,s);expect(retained.completed).toBe(60);
  const second=planWork("train-2","a",retained,10,.5,h(8));s=until(startAction(s,second.action),h(12));
  expect(workFromKernel(second,s).completed).toBe(100);
 });
 it("routes routine, stochastic and impossible tasks without generic category effects",()=>{
  const effect={workGain:10,cost:3};
  const base={id:"attempt",policyId:"fixture",effects:{2:effect}};
  const routine=applyTaskAttempt(work,pool,{...base,resolution:{kind:"automatic",outcome:2,reason:"routine feasible"}});
  expect(routine.kind).toBe("committed");expect(routine.work.completed).toBe(40);expect(routine.pool.balance).toBe(7);
  const quantity={base:1,absolute:0,multiplier:1};
  const stochastic=applyTaskAttempt(work,pool,{...base,resolution:{kind:"positive-ratio",competence:quantity,difficulty:quantity,normalSample:0,calibration:{thresholds:[-.6,-.2,.2,.6],sigma:.25,boundaryPolicy:"half-open-reference"}}});
  expect(stochastic.kind).toBe("committed");
  const impossible=applyTaskAttempt(work,pool,{...base,resolution:{kind:"impossible",reason:"NPC refuses impossible request"}});
  expect(impossible.kind).toBe("stopped");expect(impossible.work).toEqual(work);
  expect(applyTaskAttempt(work,pool,{...base,resolution:{kind:"automatic",outcome:4,reason:"fixture"}}).kind).toBe("stopped");
  expect(applyTaskAttempt(work,{...pool,balance:1},{...base,resolution:{kind:"automatic",outcome:2,reason:"fixture"}}).kind).toBe("stopped");
 });
 it("credits only established timely extensions and distinguishes timing from objective success",()=>{
  const s=(n:number)=>n*1e6;
  expect([80,35,45,100].map(duration=>assessTiming({deadline:s(60),duration:s(duration)})).map(r=>r.kind==="assessed"?r.slack/1e6:NaN)).toEqual([-20,25,15,-40]);
  expect(assessTiming({deadline:s(60),duration:s(100),extension:{amount:s(50),effectiveAt:s(20),validity:"established"}})).toMatchObject({slack:s(10),timingFeasible:true});
  expect(assessTiming({deadline:s(60),duration:s(100),extension:{amount:s(50),effectiveAt:s(61),validity:"established"}})).toMatchObject({slack:-s(40),hypotheticalExtendedSlack:s(10),timingFeasible:false});
  expect(assessTiming({deadline:s(60),duration:s(40),extension:{amount:s(50),effectiveAt:s(45),validity:"established"}})).toMatchObject({slack:s(20),timingFeasible:true});
  expect(assessTiming({deadline:s(60),duration:s(100),extension:{amount:s(50),effectiveAt:s(60),validity:"established"}}).kind).toBe("unresolved");
 });
 it("awards equal intrinsic XP once, only for established accomplishments",()=>{
  const objective={id:"rescue",intrinsicXp:100,rewardPolicyId:"fixture"};
  const accomplishment:Accomplishment={encounterId:"ruin",objectiveId:"rescue",outcome:"achieved",participants:["b","a"],adjudicationId:"fixture-success"};
  const initial={balances:{a:10,b:0},receipts:[]};
  const awarded=awardObjective(initial,objective,accomplishment);
  expect(awarded.balances).toEqual({a:110,b:100});expect(awarded.receipts).toHaveLength(2);
  expect(awardObjective(awarded,objective,{...accomplishment,participants:["a","b"]})).toEqual(awarded);
  expect(()=>awardObjective(awarded,objective,{...accomplishment,participants:["a"]})).toThrow(/Conflicting/);
  expect(awardObjective(initial,objective,{...accomplishment,outcome:"not-achieved"})).toEqual(initial);
  expect(()=>awardObjective(initial,objective,{...accomplishment,outcome:"unresolved"})).toThrow(/unresolved/);
 });
});
