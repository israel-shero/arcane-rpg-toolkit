import { describe, expect, it } from "vitest";
import { createKernel,startAction,interruptAction,cancelAction,advanceKernel,type KernelState,type ActionSpec } from "../src/kernel.js";
const ms=(v:number)=>v*1000;
const cast:ActionSpec={id:"cast",actor:"mage",duration:ms(800),milestones:[{id:"pay",at:ms(200),kind:"cost",poolId:"mana",amount:8},{id:"bolt",at:ms(600),kind:"release",flight:ms(200)}]};
const wait=(id:string,duration:number):ActionSpec=>({id,actor:"mage",duration:ms(duration),milestones:[]});
const initial=()=>createKernel([{id:"mana",unit:"mana",capacity:100,balance:100}]);
function until(s:KernelState,time:number):KernelState {
  const target=ms(time);for(let i=0;i<100;i++){const r=advanceKernel(s,target);if(r.kind!=="advanced")throw new Error(r.reason);s=r.state;if(s.time===target)return s;}throw new Error("too many events");
}
const eventTime=(s:KernelState,kind:string)=>s.log.find(e=>e.actionId==="cast"&&e.kind===kind)?.time;
describe("D89/D104 chronological kernel",()=>{
  it("reproduces the reference 300 ms pause",()=>{
    let s=startAction(initial(),cast);s=until(s,400);s=interruptAction(s,wait("interrupt",300));s=until(s,1100);
    expect(["cost","release","complete","impact"].map(k=>eventTime(s,k))).toEqual([200,900,1100,1100].map(ms));
    expect(s.pools.mana?.balance).toBe(92);
  });
  it("preserves independent release when suspended or cancelled",()=>{
    let s=until(startAction(initial(),cast),700);s=interruptAction(s,wait("interrupt",500));s=until(s,1300);
    expect(eventTime(s,"impact")).toBe(ms(800));expect(eventTime(s,"complete")).toBe(ms(1300));
    let c=until(startAction(initial(),cast),700);c=cancelAction(c,"mage");c=until(c,900);
    expect(eventTime(c,"impact")).toBe(ms(800));expect(eventTime(c,"complete")).toBeUndefined();expect(c.pools.mana?.balance).toBe(92);
  });
  it("supports nested interruptions without duplicate costs",()=>{
    let s=until(startAction(initial(),cast),300);s=interruptAction(s,wait("first",300));s=until(s,400);s=interruptAction(s,wait("nested",100));s=until(s,1300);
    expect(eventTime(s,"release")).toBe(ms(1000));expect(eventTime(s,"complete")).toBe(ms(1200));expect(s.log.filter(e=>e.kind==="cost")).toHaveLength(1);
  });
  it("cancels on interruption limit without reversing paid costs",()=>{
    let s=until(startAction(initial(),{...cast,interruptionLimit:0}),300);s=interruptAction(s,wait("interrupt",100));s=until(s,1000);
    expect(eventTime(s,"cancel")).toBe(ms(300));expect(eventTime(s,"release")).toBeUndefined();expect(s.pools.mana?.balance).toBe(92);
  });
  it("stops shared unaffordable cost batch without queue-order allocation",()=>{
    const s=createKernel([{id:"mana",unit:"mana",capacity:10,balance:10}]);
    const a=(id:string):ActionSpec=>({id,actor:id,duration:ms(10),milestones:[{id:"pay",at:ms(5),kind:"cost",poolId:"mana",amount:7}]});
    for(const order of [["a","b"],["b","a"]]) {
      const x=order.reduce((v,k)=>startAction(v,a(k)),s);
      const r=advanceKernel(x,ms(10));expect(r.kind).toBe("stopped");expect(r.state.time).toBe(ms(5));expect(r.state.pools.mana?.balance).toBe(10);
    }
  });
  it("stops at continuous depletion before unrelated event",()=>{
    const s=createKernel([{id:"mana",unit:"mana",capacity:10,balance:10}],{mana:{recoveryPerSecond:0,expenditurePerSecond:2}});
    const r=advanceKernel(s,ms(8000));expect(r.kind).toBe("stopped");expect(r.state.time).toBe(ms(5000));expect(r.state.pools.mana?.balance).toBe(0);
  });
});
