import {describe,expect,it} from "vitest";
import {createKernel,type ActionSpec} from "../src/kernel.js";
import {beginReplay,appendCommand,reexecute,replayRecorded,uniform,normalSample,observerHistory,digest,type RandomContext,type KernelCommand} from "../src/replay.js";
const context:RandomContext={stream:"detection",episode:"observer-a-cue-1",purpose:"threshold",index:0};
const manifest={engineVersion:"test-m2-reference",rulesBaseline:"D107" as const,calibrationId:"D89-fixture",contentId:"test-content",policyIds:["reference-only"],seed:"test-seed"};
describe("D106 context-associated reproducibility",()=>{
  it("isolates streams and persists episode samples independent of request order",()=>{
    const a=normalSample("seed",context);
    const b=normalSample("seed",{...context,stream:"resolution"});
    expect(b.value).not.toBe(a.value);
    expect(normalSample("seed",context)).toEqual(a);
    expect(normalSample("other",context).value).not.toBe(a.value);
    expect(uniform("seed",context,0)).toBeGreaterThan(0);expect(uniform("seed",context,1)).toBeLessThan(1);
  });
  it("has a deterministic exploratory standard-normal sanity check",()=>{
    const samples=Array.from({length:10000},(_,index)=>normalSample("statistical-fixture",{...context,index}).value);
    const mean=samples.reduce((sum,v)=>sum+v,0)/samples.length;
    const variance=samples.reduce((sum,v)=>sum+(v-mean)**2,0)/samples.length;
    expect(Math.abs(mean)).toBeLessThan(.05);expect(variance).toBeGreaterThan(.94);expect(variance).toBeLessThan(1.06);
  });
  it("replays and reexecutes the D89 command sequence including persistent random receipts",()=>{
    const cast:ActionSpec={id:"cast",actor:"mage",duration:800000,milestones:[{id:"pay",kind:"cost",at:200000,poolId:"mana",amount:8},{id:"bolt",kind:"release",at:600000,flight:200000}]};
    const commands:KernelCommand[]=[{kind:"start",spec:cast},{kind:"advance",target:400000},{kind:"advance",target:400000},{kind:"interrupt",spec:{id:"interrupt",actor:"mage",duration:300000,milestones:[]}},{kind:"advance",target:1100000},{kind:"advance",target:1100000},{kind:"advance",target:1100000}];
    const initial=createKernel([{id:"mana",unit:"mana",capacity:100,balance:100}]);
    let record=beginReplay(initial,manifest);
    for(const [index,cmd] of commands.entries())record=appendCommand(record,cmd,index===0?[normalSample(manifest.seed,context)]:[]);
    const state=reexecute(record,manifest.engineVersion);
    expect(digest(state)).toBe(digest(replayRecorded(record,manifest.engineVersion)));
    expect(state.pools.mana?.balance).toBe(92);
    expect(state.log.find(e=>e.kind==="impact")?.time).toBe(1100000);
    expect(initial.pools.mana?.balance).toBe(100);
    expect(()=>reexecute(record,"wrong-version")).toThrow(/version mismatch/);
    const corrupted=structuredClone(record);
    corrupted.steps[0]!.state.time=3;
    expect(()=>replayRecorded(corrupted,manifest.engineVersion)).toThrow(/integrity/);
  });
  it("projects only authorized observer messages without authoritative sequence IDs or hidden counts",()=>{
    const visible={audience:["a"],time:10,text:"An approaching sound"};
    const hidden={audience:["b"],time:9,text:"Hidden truth"};
    expect(observerHistory([hidden,visible],"a")).toEqual(observerHistory([visible],"a"));
    expect(observerHistory([hidden,visible],"a")).toEqual([{time:10,text:"An approaching sound"}]);
    expect(observerHistory([hidden,visible],"unknown")).toEqual([]);
  });
});
