/** D12/D22/D23/D25/D90 reference geometry, metres and integer microseconds. */
import type {ActionSpec,KernelState,Tick} from "./kernel.js";
import {digest} from "./replay.js";
export interface Hex {readonly q:number;readonly r:number;readonly elevation:number}
export interface Point {readonly x:number;readonly y:number;readonly z:number}
export interface MovementSegment {readonly to:Point;readonly speedMetresPerSecond:number}
export interface MovementPlan {readonly action:ActionSpec;readonly start:Point;readonly segments:readonly {readonly from:Point;readonly to:Point;readonly start:Tick;readonly end:Tick}[]}
function finite(v:number):number {if(!Number.isFinite(v))throw new RangeError("Nonfinite geometry");return v;}
function integer(v:number):number {if(!Number.isSafeInteger(v))throw new RangeError("Invalid integer coordinate or tick");return v;}
function point(p:Point):Point{return {x:finite(p.x),y:finite(p.y),z:finite(p.z)};}
export function hexCenter(h:Hex):Point {
  integer(h.q);integer(h.r);integer(h.elevation);
  return point({x:h.q+h.r/2,y:Math.sqrt(3)*h.r/2,z:h.elevation/2});
}
export function horizontalHexDistance(a:Hex,b:Hex):number {
  hexCenter(a);hexCenter(b);const q=integer(a.q-b.q),r=integer(a.r-b.r);
  return Math.max(Math.abs(q),Math.abs(r),Math.abs(integer(q+r)));
}
export function distance(a:Point,b:Point):number {
  point(a);point(b);return finite(Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z));
}
export const HEX_AREA=Math.sqrt(3)/2;
/** D25: exact supplied coverage fractions, not an approximate geometric boundary policy. */
export function coveredOccupiedHex(fractions:readonly number[]):boolean {
  if(!fractions.length)throw new Error("Occupied hex snapshot required");
  for(const f of fractions)if(!Number.isFinite(f)||f<0||f>1)throw new RangeError("Invalid coverage");
  return fractions.some(f=>f>=.5);
}
export function hexPolygon(h:Hex):readonly Point[] {
  const c=hexCenter(h);return Array.from({length:6},(_,i)=>({x:c.x+Math.cos((30+60*i)*Math.PI/180)/Math.sqrt(3),y:c.y+Math.sin((30+60*i)*Math.PI/180)/Math.sqrt(3),z:c.z}));
}
/** Reference planar half-plane intersection, not arbitrary AoE union/vertical geometry. */
export function halfPlaneCoverage(h:Hex,normal:Readonly<{x:number;y:number}>,offset:number):number {
  finite(normal.x);finite(normal.y);finite(offset);
  const norm=Math.hypot(normal.x,normal.y);if(norm===0||!Number.isFinite(norm))throw new Error("Invalid half-plane normal");
  const c=hexCenter(h),nx=normal.x/norm,ny=normal.y/norm,d=finite(offset/norm-nx*c.x-ny*c.y);
  const vertices=Array.from({length:6},(_,i)=>({x:Math.cos((30+60*i)*Math.PI/180)/Math.sqrt(3),y:Math.sin((30+60*i)*Math.PI/180)/Math.sqrt(3)}));
  const out:{x:number;y:number}[]=[];
  for(let i=0;i<6;i++){
    const a=vertices[i]!,b=vertices[(i+1)%6]!,fa=nx*a.x+ny*a.y-d,fb=nx*b.x+ny*b.y-d;
    if(fa<=0)out.push(a);
    if((fa<0&&fb>0)||(fa>0&&fb<0)){const t=fa/(fa-fb);out.push({x:a.x+t*(b.x-a.x),y:a.y+t*(b.y-a.y)});}
  }
  let sum=0;for(let i=0;i<out.length;i++){const a=out[i]!,b=out[(i+1)%out.length]!;sum+=a.x*b.y-b.x*a.y;}
  return Math.min(1,Math.max(0,Math.abs(sum)/2/HEX_AREA));
}
/** Exact supplied fractions may be tested directly; computed values near equality stop. */
export function computedCoverageDecision(fractions:readonly number[],uncertainty:number):boolean|"unresolved" {
  coveredOccupiedHex(fractions);if(!Number.isFinite(uncertainty)||uncertainty<0||uncertainty>=.5)throw new RangeError("Invalid geometry uncertainty");
  if(fractions.some(f=>f-uncertainty>=.5))return true;
  if(fractions.every(f=>f+uncertainty<.5))return false;
  return "unresolved";
}
/** Prescribed unobstructed path. Positive constant speeds per segment; explicit integer-tick conversion domain. */
export function planMovement(id:string,actor:string,start:Point,path:readonly MovementSegment[]):MovementPlan {
  if(!path.length)throw new Error("Empty movement path");
  let from=point(start),elapsed=0;
  const segments=path.map(segment=>{
    const to=point(segment.to),length=distance(from,to),speed=finite(segment.speedMetresPerSecond);
    if(length<=0||speed<=0)throw new Error("Zero-length/stalled movement policy unresolved");
    const duration=length/speed*1e6;
    if(!Number.isSafeInteger(duration)||duration<=0)throw new Error("Fractional microsecond movement conversion unresolved");
    const end=integer(elapsed+duration),result={from,to,start:elapsed,end};
    from=to;elapsed=end;return result;
  });
  return {action:{id,actor,duration:elapsed,milestones:[]},start:point(start),segments};
}
export function movementPosition(plan:MovementPlan,progress:Tick):Point {
  integer(progress);if(progress<0||progress>plan.action.duration)throw new RangeError("Movement progress outside plan");
  const s=plan.segments.find(segment=>progress<=segment.end);
  if(!s)throw new Error("Invalid movement plan");
  const f=(progress-s.start)/(s.end-s.start);
  return point({x:s.from.x+(s.to.x-s.from.x)*f,y:s.from.y+(s.to.y-s.from.y)*f,z:s.from.z+(s.to.z-s.from.z)*f});
}
export function positionFromKernel(plan:MovementPlan,kernel:KernelState):Point {
  if(!Object.hasOwn(kernel.actions,plan.action.id))return point(plan.start);
  const action=kernel.actions[plan.action.id]!;
  if(digest(action.spec)!==digest(plan.action))throw new Error("Movement action mismatch");
  return movementPosition(plan,action.progress);
}
/** Observer-accessible estimated motion only, never authoritative future position or hit result. */
export function predictedAim(estimate:Point,estimatedVelocity:Point,flightSeconds:number):Point {
  point(estimate);point(estimatedVelocity);if(finite(flightSeconds)<0)throw new RangeError("Negative flight");
  return point({x:estimate.x+estimatedVelocity.x*flightSeconds,y:estimate.y+estimatedVelocity.y*flightSeconds,z:estimate.z+estimatedVelocity.z*flightSeconds});
}
