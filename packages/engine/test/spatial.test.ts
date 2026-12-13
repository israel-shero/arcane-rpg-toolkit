import {describe,expect,it} from "vitest";
import fc from "fast-check";
import {hexCenter,horizontalHexDistance,distance,HEX_AREA,coveredOccupiedHex,halfPlaneCoverage,computedCoverageDecision,planMovement,positionFromKernel,predictedAim} from "../src/spatial.js";
import {createKernel,startAction,interruptAction,advanceKernel,type KernelState} from "../src/kernel.js";
const ms=(n:number)=>n*1000,origin={x:0,y:0,z:0};
function until(s:KernelState,t:number):KernelState{for(let i=0;i<20;i++){const r=advanceKernel(s,t);if(r.kind!=="advanced")throw new Error(r.reason);s=r.state;if(s.time===t)return s;}throw new Error("step limit");}
describe("D90 reference spatial geometry",()=>{
 it("separates axial graph distance, physical distance and elevation",()=>{
  const a={q:0,r:0,elevation:0},b={q:1,r:1,elevation:0};
  expect(horizontalHexDistance(a,b)).toBe(2);expect(distance(hexCenter(a),hexCenter(b))).toBeCloseTo(Math.sqrt(3),12);
  expect(distance(hexCenter(a),hexCenter({q:1,r:0,elevation:3}))).toBeCloseTo(Math.sqrt(3.25),12);
  expect(HEX_AREA).toBeCloseTo(.866025403784,10);
 });
 it("uses inclusive per-cell coverage without adding across cells",()=>{
  expect(coveredOccupiedHex([.5])).toBe(true);expect(coveredOccupiedHex([.499])).toBe(false);
  expect(coveredOccupiedHex([.4,.4])).toBe(false);expect(coveredOccupiedHex([.1,.6])).toBe(true);
  const f=halfPlaneCoverage({q:0,r:0,elevation:0},{x:1,y:0},0);
  expect(f).toBeCloseTo(.5,12);expect(computedCoverageDecision([f],1e-12)).toBe("unresolved");
  expect(computedCoverageDecision([.6],1e-12)).toBe(true);
 });
 it("checks translated hex distances and half-plane complement",()=>{
  fc.assert(fc.property(fc.integer({min:-100,max:100}),fc.integer({min:-100,max:100}),fc.integer({min:-10,max:10}),(q,r,k)=>{
   const a={q,r,elevation:0},b={q:q+1,r,elevation:0};
   expect(distance(hexCenter(a),hexCenter(b))).toBeCloseTo(1,10);
   const c=hexCenter(a),offset=c.x+k/10;
   expect(halfPlaneCoverage(a,{x:1,y:0},offset)+halfPlaneCoverage(a,{x:-1,y:0},-offset)).toBeCloseTo(1,10);
  }),{seed:90,numRuns:500});
 });
 it("tracks actual action progress through suspension and terrain segments",()=>{
  const plan=planMovement("move","mage",origin,[{to:{x:6,y:0,z:0},speedMetresPerSecond:4}]);
  expect(plan.action.duration).toBe(ms(1500));
  let s=until(startAction(createKernel(),plan.action),ms(500));
  expect(positionFromKernel(plan,s).x).toBe(2);
  s=interruptAction(s,{id:"interrupt",actor:"mage",duration:ms(750),milestones:[]});
  s=until(s,ms(1250));expect(positionFromKernel(plan,s).x).toBe(2);
  s=until(s,ms(1750));expect(positionFromKernel(plan,s).x).toBe(4);
  s=until(s,ms(2250));expect(positionFromKernel(plan,s).x).toBe(6);
  expect(planMovement("slow","mage",origin,[{to:{x:6,y:0,z:0},speedMetresPerSecond:2}]).action.duration).toBe(ms(3000));
  expect(planMovement("mixed","mage",origin,[{to:{x:2,y:0,z:0},speedMetresPerSecond:4},{to:{x:5,y:0,z:0},speedMetresPerSecond:2},{to:{x:6,y:0,z:0},speedMetresPerSecond:4}]).action.duration).toBe(ms(2250));
 });
 it("does not invent movement timing or hit policy",()=>{
  expect(()=>planMovement("move","mage",origin,[{to:{x:1,y:0,z:0},speedMetresPerSecond:3}])).toThrow(/Fractional/);
  expect(predictedAim(origin,{x:2,y:0,z:0},.5)).toEqual({x:1,y:0,z:0});
 });
});
