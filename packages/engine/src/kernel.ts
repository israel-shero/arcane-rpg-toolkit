/** D89/D104 representative chronological kernel; integer microsecond timestamps. */
import { advanceResource, debitResource, type ResourcePool, type ResourceRates } from "./resources.js";

export type Tick = number;
export type Milestone =
  | { readonly id:string; readonly at:Tick; readonly kind:"cost"; readonly poolId:string; readonly amount:number }
  | { readonly id:string; readonly at:Tick; readonly kind:"release"; readonly flight:Tick }
  | { readonly id:string; readonly at:Tick; readonly kind:"effect" };
export interface ActionSpec {
  readonly id:string; readonly actor:string; readonly duration:Tick;
  readonly milestones:readonly Milestone[];
  readonly interruptionLimit?:number;
}
interface Action {
  readonly spec:ActionSpec; progress:Tick; status:"running"|"paused"|"completed"|"cancelled";
  completed:string[]; interruptions:number;
}
export interface TimelineEvent {
  readonly id:string; readonly time:Tick; readonly actionId:string;
  readonly kind:"cost"|"release"|"effect"|"impact"|"complete"|"pause"|"resume"|"cancel"|"start";
  readonly milestoneId?:string;
}
interface Flight { readonly actionId:string; readonly milestoneId:string; readonly due:Tick }
export interface KernelState {
  time:Tick; actions:Record<string,Action>; stacks:Record<string,string[]>;
  flights:Flight[]; pools:Record<string,ResourcePool>; rates:Record<string,ResourceRates>;
  log:TimelineEvent[];
}
export type AdvanceResult =
  | {kind:"advanced";state:KernelState;batch:readonly TimelineEvent[]}
  | {kind:"stopped";state:KernelState;reason:string};
function tick(n:number):Tick {
  if(!Number.isSafeInteger(n)||n<0) throw new RangeError("Expected nonnegative safe integer microseconds");
  return n;
}
function plus(a:Tick,b:Tick):Tick {return tick(a+b);}
function id(s:string):void {if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(s)||Object.hasOwn(Object.prototype,s)) throw new Error("Invalid identifier: "+s);}
function amount(n:number):void {if(!Number.isFinite(n)||n<0) throw new RangeError("Invalid resource amount");}
const copy=(state:KernelState):KernelState=>structuredClone(state);
function event(s:KernelState, actionId:string,kind:TimelineEvent["kind"],milestoneId?:string):TimelineEvent {
  const identity=JSON.stringify([actionId,kind,milestoneId??null,s.time,s.log.length]);
  const e:TimelineEvent={id:identity,time:s.time,actionId,kind,...(milestoneId===undefined?{}:{milestoneId})};
  s.log.push(e);return e;
}
export function createKernel(pools:readonly ResourcePool[]=[],rates:Readonly<Record<string,ResourceRates>>={}):KernelState {
  const s:KernelState={time:0,actions:{},stacks:{},flights:[],pools:{},rates:{},log:[]};
  for(const p of pools){id(p.id);if(Object.hasOwn(s.pools,p.id))throw new Error("Duplicate pool");debitResource(p,0);s.pools[p.id]={...p};}
  for(const [key,r] of Object.entries(rates)){if(!Object.hasOwn(s.pools,key))throw new Error("Unknown rate pool");amount(r.recoveryPerSecond);amount(r.expenditurePerSecond);s.rates[key]={...r};}
  return s;
}
function validateSpec(s:KernelState,spec:ActionSpec):void {
  id(spec.id);id(spec.actor);tick(spec.duration);
  if(spec.duration===0)throw new Error("Zero-duration action policy unresolved");
  if(Object.hasOwn(s.actions,spec.id))throw new Error("Duplicate action");
  if(spec.interruptionLimit!==undefined)tick(spec.interruptionLimit);
  const seen=new Set<string>();
  for(const m of spec.milestones){id(m.id);tick(m.at);if(m.at>spec.duration||seen.has(m.id))throw new Error("Invalid milestone");seen.add(m.id);
    if(m.kind==="release"){tick(m.flight);if(m.flight===0)throw new Error("Zero-flight release/impact ordering policy unresolved");}
    if(m.kind==="cost"){amount(m.amount);if(!Object.hasOwn(s.pools,m.poolId))throw new Error("Unknown cost pool");}
  }
}
function top(s:KernelState,actor:string):Action|undefined {
  const key=s.stacks[actor]?.at(-1);return key===undefined?undefined:s.actions[key];
}
function pendingNow(s:KernelState):boolean {
  return s.flights.some(f=>f.due===s.time)||Object.values(s.actions).some(a=>a.status==="running"&&(a.progress===a.spec.duration||a.spec.milestones.some(m=>m.at===a.progress&&!a.completed.includes(m.id))));
}
function start(s:KernelState,spec:ActionSpec):void {
  s.actions[spec.id]={spec:structuredClone(spec),progress:0,status:"running",completed:[],interruptions:0};
  (s.stacks[spec.actor]??=[]).push(spec.id);event(s,spec.id,"start");
}
/** Command boundary: callers must resolve pending same-time events first under an explicit fixture policy.
 * No submission-order rule for simultaneous decisions is established. */
export function startAction(state:KernelState,spec:ActionSpec):KernelState {
  validateSpec(state,spec);if(pendingNow(state))throw new Error("Unresolved same-time command/event ordering");
  if(top(state,spec.actor))throw new Error("Actor busy; compatibility requires explicit policy");
  // Only known initiation costs are checked; later costs are not reserved.
  const initial=new Map<string,number>();
  for(const m of spec.milestones)if(m.kind==="cost"&&m.at===0)initial.set(m.poolId,(initial.get(m.poolId)??0)+m.amount);
  for(const [key,cost] of initial)if(debitResource(state.pools[key]!,cost).kind!=="paid")throw new Error("Known initiation insufficiency");
  const s=copy(state);start(s,spec);return s;
}
export function interruptAction(state:KernelState,spec:ActionSpec):KernelState {
  validateSpec(state,spec);if(pendingNow(state))throw new Error("Unresolved same-time command/event ordering");
  const current=top(state,spec.actor);if(!current||current.status!=="running")throw new Error("No running action to interrupt");
  const initial=new Map<string,number>();
  for(const m of spec.milestones)if(m.kind==="cost"&&m.at===0)initial.set(m.poolId,(initial.get(m.poolId)??0)+m.amount);
  for(const [key,cost] of initial)if(debitResource(state.pools[key]!,cost).kind!=="paid")throw new Error("Known initiation insufficiency");
  const s=copy(state),a=top(s,spec.actor)!;a.interruptions++;
  if(a.spec.interruptionLimit!==undefined&&a.interruptions>a.spec.interruptionLimit){
    a.status="cancelled";s.stacks[spec.actor]!.pop();event(s,a.spec.id,"cancel");
  }else{a.status="paused";event(s,a.spec.id,"pause");}
  start(s,spec);return s;
}
function resume(s:KernelState,actor:string):void {
  const previous=top(s,actor);if(previous){if(previous.status!=="paused")throw new Error("Invalid suspension stack");previous.status="running";event(s,previous.spec.id,"resume");}
}
export function cancelAction(state:KernelState,actor:string):KernelState {
  if(pendingNow(state))throw new Error("Unresolved same-time command/event ordering");
  const s=copy(state),a=top(s,actor);if(!a)throw new Error("No active action");
  a.status="cancelled";s.stacks[actor]!.pop();event(s,a.spec.id,"cancel");resume(s,actor);return s;
}
/** Due times are derived from current progress instead of retaining stale queued action milestones. */
export function nextEventTime(s:KernelState):Tick|undefined {
  const times=s.flights.map(f=>f.due);
  for(const a of Object.values(s.actions))if(a.status==="running"){
    times.push(plus(s.time,a.spec.duration-a.progress));
    for(const m of a.spec.milestones)if(!a.completed.includes(m.id))times.push(plus(s.time,m.at-a.progress));
  }
  return times.length?Math.min(...times):undefined;
}
/** Advance at most one timestamp; explicit stop on unresolved fractional depletion or resource conflicts.
 * Timestamp batches expose effects together; ENG-007 owns combat-effect reconciliation. */
export function advanceKernel(state:KernelState,target:Tick):AdvanceResult {
  tick(target);if(target<state.time)throw new RangeError("Cannot reverse time");
  const due=nextEventTime(state);
  const end=Math.min(target,due??target);
  const dt=end-state.time;
  let stopAt=dt, depletion=false;
  for(const [key,rates] of Object.entries(state.rates)){
    const r=advanceResource(state.pools[key]!,rates,dt/1e6);
    if(r.kind==="unresolved")return {kind:"stopped",state:copy(state),reason:r.reason};
    if(r.kind==="depleted"){
      const us=r.elapsedSeconds*1e6;
      if(!Number.isSafeInteger(us))return {kind:"stopped",state:copy(state),reason:"Fractional microsecond depletion policy unresolved"};
      if(us<=stopAt){stopAt=us;depletion=true;}
    }
  }
  const s=copy(state);
  for(const [key,rates] of Object.entries(s.rates)){
    const r=advanceResource(s.pools[key]!,rates,stopAt/1e6);
    if(r.kind==="unresolved")return {kind:"stopped",state:copy(state),reason:r.reason};
    s.pools[key]=r.pool;
  }
  s.time=plus(s.time,stopAt);
  for(const a of Object.values(s.actions))if(a.status==="running")a.progress=plus(a.progress,stopAt);
  if(depletion)return {kind:"stopped",state:s,reason:"Resource depleted; action-specific failure policy required"};
  if(due!==s.time)return {kind:"advanced",state:s,batch:[]};
  const from=s.log.length;
  const running=Object.values(s.actions).filter(a=>a.status==="running").sort((a,b)=>a.spec.id.localeCompare(b.spec.id));
  const pending=running.flatMap(a=>a.spec.milestones.filter(m=>m.at===a.progress&&!a.completed.includes(m.id)).map(m=>({a,m}))).sort((x,y)=>x.a.spec.id.localeCompare(y.a.spec.id)||x.m.id.localeCompare(y.m.id));
  const totals=new Map<string,number>();
  for(const {m} of pending)if(m.kind==="cost")totals.set(m.poolId,(totals.get(m.poolId)??0)+m.amount);
  for(const [key,cost] of totals)if(debitResource(s.pools[key]!,cost).kind!=="paid")return {kind:"stopped",state:s,reason:"Unaffordable simultaneous cost batch; allocation/failure policy unresolved"};
  // All debits are checked against shared pre-batch state before any commit.
  for(const [key,cost] of totals)s.pools[key]=debitResource(s.pools[key]!,cost).pool;
  for(const {a,m} of pending){
    a.completed.push(m.id);event(s,a.spec.id,m.kind,m.id);
    if(m.kind==="release")s.flights.push({actionId:a.spec.id,milestoneId:m.id,due:plus(s.time,m.flight)});
  }
  const impacts=s.flights.filter(f=>f.due===s.time).sort((a,b)=>a.actionId.localeCompare(b.actionId)||a.milestoneId.localeCompare(b.milestoneId));
  s.flights=s.flights.filter(f=>f.due!==s.time);
  for(const f of impacts)event(s,f.actionId,"impact",f.milestoneId);
  for(const a of running)if(a.progress===a.spec.duration){a.status="completed";s.stacks[a.spec.actor]!.pop();event(s,a.spec.id,"complete");resume(s,a.spec.actor);}
  return {kind:"advanced",state:s,batch:s.log.slice(from)};
}
