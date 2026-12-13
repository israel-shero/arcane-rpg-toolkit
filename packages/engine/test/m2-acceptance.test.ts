import {describe,expect,it} from "vitest";
import fc from "fast-check";
import {createKernel,startAction,interruptAction,advanceKernel,type KernelState,type ActionSpec} from "../src/kernel.js";
import {createCombat,type CombatBinding} from "../src/combat.js";
import {beginCombatReplay,appendCombatCommand,recordUntil,playbackCombat,reexecuteCombat} from "../src/combat-replay.js";
import {digest} from "../src/replay.js";
const ms=(v:number)=>v*1000;
const pool=(id:string)=>({id,unit:id,capacity:100,balance:100});
const bolt:ActionSpec={id:"bolt",actor:"mage",duration:ms(800),milestones:[{id:"pay",kind:"cost",at:ms(600),poolId:"caster-mana",amount:8},{id:"release",kind:"release",at:ms(600),flight:ms(200)}]};
const defense:ActionSpec={id:"defense",actor:"defender",duration:ms(200),milestones:[{id:"pay",kind:"cost",at:ms(200),poolId:"defender-mana",amount:5}]};
const melee:ActionSpec={id:"melee",actor:"mage",duration:ms(600),milestones:[{id:"pay",kind:"cost",at:ms(600),poolId:"caster-stamina",amount:5}]};
const bindings:CombatBinding[]=[
  {actionId:"bolt",eventKind:"impact",milestoneId:"release",effect:{id:"bolt-hit",kind:"attack",targetHp:"defender-hp",components:[{amount:25,origin:"magic",mechanism:"physical"}],interception:{barrierId:"barrier",covered:true,resistanceSufficient:true}}},
  {actionId:"defense",eventKind:"complete",effect:{id:"activate",kind:"activate",barrier:{id:"barrier",targetHp:"defender-hp",manaPool:"defender-mana",integrity:30,duration:ms(3000),maintenancePerSecond:1,loadPerDamage:.1}}},
  {actionId:"melee",eventKind:"complete",effect:{id:"melee-hit",kind:"attack",targetHp:"defender-hp",components:[{amount:20,origin:"martial",mechanism:"physical"}]}},
];
const manifest={engineVersion:"m2-reference-test",rulesBaseline:"D107" as const,calibrationId:"D95-reference",contentId:"D92-reference",policyIds:["nominal-fixture-only"],seed:"D95-test"};
describe("D107 M2 integrated combat acceptance",()=>{
  it("saves, serializes and replays the D95 kernel and combat receipts",()=>{
    const initial=createCombat(createKernel([pool("caster-mana"),pool("caster-stamina"),pool("defender-mana"),pool("defender-hp")]));
    let r=beginCombatReplay(initial,bindings,manifest);
    r=appendCombatCommand(r,{kind:"start",spec:bolt});r=recordUntil(r,ms(600),20);
    r=appendCombatCommand(r,{kind:"start",spec:defense});r=recordUntil(r,ms(800),20);
    expect(playbackCombat(r,manifest.engineVersion).barriers.barrier?.remainingIntegrity).toBe(5);
    r=recordUntil(r,ms(3900),20);r=appendCombatCommand(r,{kind:"start",spec:melee});r=recordUntil(r,ms(4500),20);
    const saved=JSON.parse(JSON.stringify(r)) as typeof r;
    const replayed=reexecuteCombat(saved,manifest.engineVersion);
    expect(digest(replayed)).toBe(digest(playbackCombat(saved,manifest.engineVersion)));
    expect(replayed.kernel.pools["caster-mana"]?.balance).toBe(92);
    expect(replayed.kernel.pools["defender-mana"]?.balance).toBeCloseTo(89.5,10);
    expect(replayed.kernel.pools["defender-hp"]?.balance).toBe(80);
    expect(replayed.kernel.pools["caster-stamina"]?.balance).toBe(95);
    expect(replayed.receipts.map(e=>[e.kind,e.time])).toEqual([["activation",ms(800)],["attack",ms(800)],["expiry",ms(3800)],["attack",ms(4500)]]);
    expect(initial.kernel.pools["defender-hp"]?.balance).toBe(100);
    const tampered={...saved,bindings:[]};expect(()=>playbackCombat(tampered,manifest.engineVersion)).toThrow(/hash mismatch/);
  });
  it("preserves progress timing across randomized single pauses without duplicate costs",()=>{
    function until(s:KernelState,time:number):KernelState{
      for(let i=0;i<30;i++){const r=advanceKernel(s,time);if(r.kind!=="advanced")throw new Error(r.reason);s=r.state;if(s.time===time)return s;}throw new Error("Step limit");
    }
    fc.assert(fc.property(fc.integer({min:1,max:799}).filter(v=>v!==600),fc.integer({min:1,max:1000}),(at,pause)=>{
      let s=startAction(createKernel([pool("caster-mana")]),bolt);
      s=until(s,ms(at));s=interruptAction(s,{id:"pause",actor:"mage",duration:ms(pause),milestones:[]});s=until(s,ms(1000+pause));
      const time=(kind:string)=>s.log.find(e=>e.actionId==="bolt"&&e.kind===kind)?.time;
      expect(time("release")).toBe(ms(600+(at<600?pause:0)));
      expect(time("impact")).toBe(ms(800+(at<600?pause:0)));
      expect(time("complete")).toBe(ms(800+pause));
      expect(s.log.filter(e=>e.actionId==="bolt"&&e.kind==="cost")).toHaveLength(1);
      expect(s.pools["caster-mana"]?.balance).toBe(92);
    }),{seed:89,numRuns:250});
  });
});
