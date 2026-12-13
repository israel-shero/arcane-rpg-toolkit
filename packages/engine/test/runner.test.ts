import {describe,expect,it} from "vitest";
import {createKernel} from "../src/kernel.js";
import {createCombat} from "../src/combat.js";
import {beginCombatReplay,reexecuteCombat} from "../src/combat-replay.js";
import {EncounterHost,type HostConfig} from "../src/runner.js";
import {digest} from "../src/replay.js";
import {planMovement} from "../src/spatial.js";
const move=planMovement("a-move","a",{x:0,y:0,z:0},[{to:{x:1,y:0,z:0},speedMetresPerSecond:4}]);
const bAction={id:"b-action",actor:"b",duration:250000,milestones:[]};
const record=()=>beginCombatReplay(createCombat(createKernel([{id:"a-mana",unit:"mana",capacity:100,balance:10},{id:"b-mana",unit:"mana",capacity:100,balance:99}])),[],{engineVersion:"m3-test",rulesBaseline:"D107",calibrationId:"D90-reference",contentId:"test",policyIds:["disjoint-reference-commands"],seed:"test"});
const config:HostConfig={observers:[{id:"alice",actor:"a",resourceIds:["a-mana"],movementPlans:[move]},{id:"bob",actor:"b",resourceIds:["b-mana"],movementPlans:[]}],opportunities:[
 {id:"a-choice",observer:"alice",opens:0,closes:100000,choices:[{id:"move",label:"Move",command:{kind:"start",spec:move.action}},{id:"wait",label:"Wait"}]},
 {id:"b-choice",observer:"bob",opens:0,closes:100000,choices:[{id:"act",label:"Act",command:{kind:"start",spec:bAction}},{id:"wait",label:"Wait"}]}
],messages:[{audience:["alice"],time:0,text:"A sound ahead"},{audience:["bob"],time:0,text:"Hidden intent"},{audience:["alice"],time:200000,text:"Later cue"}]};
describe("D105 representative interactive host",()=>{
 it("pauses simulation at a decision, seals choices, and replays canonical simultaneous commands",()=>{
  const run=(reverse:boolean)=>{
   const h=new EncounterHost(record(),config);h.advance(500000,20);
   const before=h.view("bob");
   expect(h.view("alice").time).toBe(100000);expect(h.view("alice").messages).toEqual([{time:0,text:"A sound ahead"}]);
   expect(h.view("alice").resources.map(r=>r.id)).toEqual(["a-mana"]);
   if(reverse){h.submit("bob","b-choice","act");expect(h.view("alice").decision?.submitted).toBe(false);h.submit("alice","a-choice","move");}
   else{h.submit("alice","a-choice","move");expect(h.view("bob")).toEqual(before);h.advance(500000,20);expect(h.view("alice").time).toBe(100000);h.submit("bob","b-choice","act");}
   h.advance(350000,20);expect(h.view("alice").positions[0]?.position.x).toBe(1);
   expect(h.view("alice").messages.map(m=>m.text)).toEqual(["A sound ahead","Later cue"]);
   const r=h.exportRecord();expect(reexecuteCombat(r,"m3-test").kernel.time).toBe(350000);return digest(r);
  };
  expect(run(false)).toBe(run(true));
 });
 it("rejects unauthorized choices and supports explicit revocation",()=>{
  const h=new EncounterHost(record(),config);
  expect(()=>h.setStanding("alice","b-choice","act")).toThrow(/Unavailable/);
  h.setStanding("alice","a-choice","move");h.setStanding("alice","a-choice",null);
  h.advance(100000,10);expect(h.view("alice").decision?.submitted).toBe(false);
  expect(()=>h.submit("alice","b-choice","act")).toThrow(/Unavailable/);
  expect(()=>h.view("stranger")).toThrow(/Unknown/);
 });
 it("keeps conflicting simultaneous actor commands uncommitted",()=>{
  const extra={...config.opportunities[0]!,id:"other",choices:[{id:"move",label:"Move",command:{kind:"start",spec:{...move.action,id:"other-move"}}}]} as const;
  const h=new EncounterHost(record(),{...config,opportunities:[...config.opportunities,extra]});
  h.advance(100000,10);h.submit("alice","a-choice","move");h.submit("alice","other","move");h.submit("bob","b-choice","act");
  expect(h.view("alice").status).toBe("stopped");
  expect(Object.keys(h.exportRecord().steps.at(-1)!.snapshot.kernel.actions)).toEqual([]);
 });
});
