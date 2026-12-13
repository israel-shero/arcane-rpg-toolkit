import {describe,expect,it} from "vitest";
import {awarenessTime,evidenceScore,recognitionPublication,recognitionWeights,persistentOffset,refineWeight,timingUncertainty,combineIndependentMedians,conditionTiming,remainingCdf,remainingQuantile,consolidateWindows,responseRisk,riskDeadline} from "../src/observer.js";
import {normalSample} from "../src/replay.js";
const context={stream:"detection",episode:"cue-a",purpose:"threshold",index:0};
const weights=recognitionWeights([{id:"full",prior:.5,support:.8,offset:0},{id:"quick",prior:.3,support:.2,offset:0},{id:"unknown",prior:.2,support:-.1,offset:0}],1,1);
describe("D70–86 observer reference models",()=>{
 it("persists detection threshold and separates crossing from awareness",()=>{
  const episode={context,sensitivity:1,latencyMs:250,sigma:.45};
  const h=Math.exp(.45*normalSample("seed",context).value);
  const ramp={slopePerMs:.005,maxStrength:Math.max(2,h)};
  expect(awarenessTime("seed",episode,ramp)).toBeCloseTo(h/.005+250,10);
  expect(awarenessTime("seed",episode,ramp)).toBe(awarenessTime("seed",episode,ramp));
  expect(awarenessTime("seed",episode,{...ramp,maxStrength:0})).toBeUndefined();
 });
 it("uses perceived reliability, distinct cues, and awareness-constrained publication",()=>{
  expect(evidenceScore([])).toBeUndefined();
  const cues=[{id:"a",diagnosticity:.6,perceivedInconsistency:0},{id:"b",diagnosticity:-1.2,perceivedInconsistency:3}];
  expect(evidenceScore(cues)).toBeCloseTo(.3,10);
  expect(()=>evidenceScore([cues[0]!,cues[0]!])).toThrow(/Repeated/);
  expect(recognitionPublication(0,250,250,300,.5)).toBe(425);
  expect(recognitionPublication(400,250,250,300,.5)).toBe(700);
  expect(persistentOffset("seed",context)).toBe(persistentOffset("seed",context));
 });
 it("normalizes recognition and preserves parent mass",()=>{
  expect(weights.map(w=>w.probability)).toEqual(expect.arrayContaining([expect.closeTo(.670,3),expect.closeTo(.221,3),expect.closeTo(.109,3)]));
  const children=refineWeight(weights[0]!,[{id:"a",probability:.3},{id:"b",probability:.7}]);
  expect(children.reduce((s,w)=>s+w.probability,0)).toBeCloseTo(weights[0]!.probability,12);
 });
 it("reproduces D80–83 prediction and stable conditioning",()=>{
  expect(timingUncertainty(.05,.25,4)).toBeCloseTo(Math.hypot(.05,.0625),12);
  expect(combineIndependentMedians([{id:"a",medianMs:600,sigma:.3},{id:"b",medianMs:450,sigma:.15},{id:"c",medianMs:500,sigma:.2}])).toBeCloseTo(483.7779206,5);
  const single=[{id:"one",probability:1,medianMs:500,sigma:.25}];
  expect(remainingQuantile(single,0,.05)).toBeCloseTo(331.4,0);
  const elapsed=500*Math.exp(3);
  expect(remainingCdf(single,elapsed,elapsed*.01)).toBeCloseTo(.38225215,5);
  const mix=[{id:"full",probability:.65,medianMs:600,sigma:.2},{id:"quick",probability:.35,medianMs:300,sigma:.2}];
  expect(remainingQuantile(mix,0,.05)).toBeCloseTo(242,0);
  expect(conditionTiming(mix,400)[0]!.probability).toBeCloseTo(.9603,3);
 });
 it("consolidates only compatible supplied windows",()=>{
  expect(consolidateWindows([{id:"a",opens:100,closes:450},{id:"b",opens:250,closes:550},{id:"c",opens:350,closes:600},{id:"d",opens:700,closes:950}])).toEqual([{time:450,ids:["a","b","c"]},{time:950,ids:["d"]}]);
 });
 it("separates expected loss, severe risk and feasibility",()=>{
  const hs=weights.map((w,i)=>({...w,medianMs:[600,300,250][i]!,sigma:[.2,.2,.35][i]!,consequence:[40,25,100][i]!,preventionProbability:[.65,.75,.60][i]!}));
  const risk=responseRisk(hs,0,120,6,60);
  expect(risk.loss).toBeCloseTo(21.24132,4);expect(risk.severeRisk).toBeCloseTo(.0447793,5);
  expect(riskDeadline(hs,120,60,.05,1000)).toBeCloseTo(38.940152,2);
  const specific=hs.map((h,i)=>({...h,preventionProbability:[.95,.15,.05][i]!}));
  expect(riskDeadline(specific,200,60,.05,1000)).toBeUndefined();
 });
});
