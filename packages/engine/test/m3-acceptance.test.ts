import {describe,expect,it} from "vitest";
import {createKernel} from "../src/kernel.js";
import {createCombat,type CombatBinding} from "../src/combat.js";
import {beginCombatReplay,appendCombatCommand,reexecuteCombat} from "../src/combat-replay.js";
import {EncounterHost,type HostConfig} from "../src/runner.js";
import {planMovement} from "../src/spatial.js";
import {remainingQuantile,consolidateWindows} from "../src/observer.js";
import {digest} from "../src/replay.js";
const ms=(n:number)=>n*1000;
const pool=(id:string)=>({id,unit:"reference-points",capacity:100,balance:100});
const bolt={id:"bolt",actor:"mage",duration:ms(800),milestones:[{id:"pay",at:ms(600),kind:"cost" as const,poolId:"caster-mana",amount:8},{id:"release",at:ms(600),kind:"release" as const,flight:ms(200)}]};
const defense={id:"defense",actor:"defender",duration:ms(200),milestones:[{id:"pay",at:ms(200),kind:"cost" as const,poolId:"defender-mana",amount:5}]};
const move=planMovement("scout-move","scout",{x:0,y:0,z:0},[{to:{x:1,y:0,z:0},speedMetresPerSecond:4}]);
const bindings:CombatBinding[]=[
 {actionId:"bolt",eventKind:"impact",milestoneId:"release",effect:{id:"bolt-hit",kind:"attack",targetHp:"defender-hp",components:[{amount:25,origin:"magic",mechanism:"physical"}],interception:{barrierId:"barrier",covered:true,resistanceSufficient:true}}},
 {actionId:"defense",eventKind:"complete",effect:{id:"activate",kind:"activate",barrier:{id:"barrier",targetHp:"defender-hp",manaPool:"defender-mana",integrity:30,duration:ms(3000),maintenancePerSecond:1,loadPerDamage:.1}}}
];
describe("M3 integrated interactive reference",()=>{
 it("routes an authorized reaction through the actual combat and movement engines",()=>{
  // D95 known reference impact time is a fixture assumption, not access to hidden timing.
  const impact=ms(800),deadline=impact-defense.duration;
  expect(consolidateWindows([{id:"defense",opens:ms(500),closes:deadline}])).toEqual([{time:deadline,ids:["defense"]}]);
  expect(remainingQuantile([{id:"estimated-threat",probability:1,medianMs:500,sigma:.25}],0,.05)).toBeCloseTo(331.4,0);
  const config:HostConfig={observers:[{id:"defender-player",actor:"defender",resourceIds:["defender-hp","defender-mana"],movementPlans:[]},{id:"scout-player",actor:"scout",resourceIds:[],movementPlans:[move]}],
   opportunities:[{id:"defense-choice",observer:"defender-player",opens:ms(500),closes:deadline,choices:[{id:"defend",label:"Defensive magic",command:{kind:"start",spec:defense}}]},
    {id:"scout-choice",observer:"scout-player",opens:ms(500),closes:deadline,choices:[{id:"move",label:"Move to adjacent hex",command:{kind:"start",spec:move.action}},{id:"wait",label:"Wait"}]}],
   messages:[{audience:["defender-player"],time:ms(500),text:"A spell is approaching; defensive magic can intercept."},{audience:["scout-player"],time:ms(500),text:"An adjacent hex is available."}]};
  const run=(reverse:boolean)=>{
   let record=beginCombatReplay(createCombat(createKernel([pool("caster-mana"),pool("defender-hp"),pool("defender-mana")])),bindings,{engineVersion:"m3-integrated",rulesBaseline:"D107",calibrationId:"D95-reference",contentId:"D92-reference",policyIds:["nominal-fixture-only","disjoint-reference-commands"],seed:"m3-test"});
   record=appendCombatCommand(record,{kind:"start",spec:bolt});
   const host=new EncounterHost(record,config);host.advance(ms(1000),20);
   const before=host.view("defender-player");
   expect(before.time).toBe(deadline);expect(before.decision?.id).toBe("defense-choice");
   expect(before.messages.map(m=>m.text)).toEqual(["A spell is approaching; defensive magic can intercept."]);
   expect(before.resources.map(p=>p.id)).toEqual(["defender-hp","defender-mana"]);
   if(reverse){host.submit("scout-player","scout-choice","move");expect(host.view("defender-player")).toEqual(before);host.submit("defender-player","defense-choice","defend");}
   else{host.submit("defender-player","defense-choice","defend");host.submit("scout-player","scout-choice","move");}
   host.advance(ms(3800),20);
   expect(host.view("scout-player").positions[0]?.position.x).toBe(1);
   const r=host.exportRecord(),state=reexecuteCombat(r,"m3-integrated");
   expect(state.kernel.pools["defender-hp"]?.balance).toBe(100);
   expect(state.kernel.pools["defender-mana"]?.balance).toBeCloseTo(89.5,10);
   expect(state.barriers.barrier?.remainingIntegrity).toBe(5);
   expect(state.receipts.find(x=>x.effectId==="bolt-hit")?.prevented).toBe(25);
   return digest(r);
  };
  expect(run(false)).toBe(run(true));
 });
});
