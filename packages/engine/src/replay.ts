/** D103/D106 reference reproducibility infrastructure; authoritative logs are not observer payloads. */
import {createHash,createHmac} from "node:crypto";
import {advanceKernel,cancelAction,interruptAction,startAction,type ActionSpec,type KernelState,type Tick,type TimelineEvent} from "./kernel.js";

/** Canonical JSON for the supported plain-data state domain. Reject values JSON silently loses. */
export function canonical(value:unknown):string {
  if(value===null||typeof value==="boolean"||typeof value==="string")return JSON.stringify(value);
  if(typeof value==="number"){
    if(!Number.isFinite(value))throw new RangeError("Nonfinite canonical number");
    return JSON.stringify(value);
  }
  if(Array.isArray(value)){
    for(let i=0;i<value.length;i++)if(!Object.hasOwn(value,i))throw new Error("Sparse canonical array");
    return "["+value.map(canonical).join(",")+"]";
  }
  if(typeof value==="object"&&value!==null&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null)){
    const entries=Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0);
    return "{"+entries.map(([k,v])=>JSON.stringify(k)+":"+canonical(v)).join(",")+"}";
  }
  throw new Error("Unsupported canonical value");
}
export function digest(value:unknown):string{return createHash("sha256").update(canonical(value),"utf8").digest("hex");}
export interface RandomContext {
  readonly stream:string; readonly episode:string; readonly purpose:string; readonly index:number;
}
export const randomAlgorithm="hmac-sha256-u52-box-muller-v1" as const;
function validateContext(context:RandomContext):void {
  if(![context.stream,context.episode,context.purpose].every(v=>typeof v==="string"&&v.length>0)||!Number.isSafeInteger(context.index)||context.index<0)throw new Error("Invalid random context");
}
/** Keyed context isolates streams; repeated context intentionally reproduces the persistent sample. */
export function uniform(seed:string,context:RandomContext,lane:0|1=0):number {
  if(!seed)throw new Error("Missing explicit simulation seed");
  validateContext(context);
  if(lane!==0&&lane!==1)throw new Error("Invalid sample lane");
  const hash=createHmac("sha256",seed).update(canonical([randomAlgorithm,context,lane]),"utf8").digest();
  const n=Number(hash.readBigUInt64BE(0)>>12n);
  return (n+.5)/2**52;
}
export interface RandomReceipt {
  readonly algorithm:typeof randomAlgorithm; readonly context:RandomContext; readonly distribution:"normal-standard"; readonly value:number;
}
export function normalSample(seed:string,context:RandomContext):RandomReceipt {
  const u=uniform(seed,context,0),v=uniform(seed,context,1);
  return {algorithm:randomAlgorithm,context:{...context},distribution:"normal-standard",value:Math.sqrt(-2*Math.log(u))*Math.cos(2*Math.PI*v)};
}
export interface ReplayManifest {
  readonly schemaVersion:1; readonly engineVersion:string; readonly runtimeVersion:string; readonly rulesBaseline:"D107";
  readonly calibrationId:string;readonly contentId:string;readonly policyIds:readonly string[];
  readonly randomAlgorithm:typeof randomAlgorithm;readonly seed:string;readonly initialStateHash:string;
}
export type KernelCommand =
  | {readonly kind:"start";readonly spec:ActionSpec}
  | {readonly kind:"interrupt";readonly spec:ActionSpec}
  | {readonly kind:"cancel";readonly actor:string}
  | {readonly kind:"advance";readonly target:Tick};
export interface RecordedStep {
  readonly sequence:number;readonly previousHash:string;readonly command:KernelCommand;
  readonly result:"advanced"|"stopped";readonly reason?:string;readonly events:readonly TimelineEvent[];
  readonly samples:readonly RandomReceipt[];readonly state:KernelState;readonly stateHash:string;readonly hash:string;
}
export interface ReplayRecord {readonly manifest:ReplayManifest;readonly initial:KernelState;readonly steps:readonly RecordedStep[]}
type ManifestInput=Omit<ReplayManifest,"schemaVersion"|"randomAlgorithm"|"initialStateHash"|"runtimeVersion">;
export function beginReplay(initial:KernelState,input:ManifestInput):ReplayRecord {
  if(input.rulesBaseline!=="D107"||![input.engineVersion,input.calibrationId,input.contentId,input.seed].every(x=>x.length>0)||input.policyIds.some(x=>!x))throw new Error("Incomplete manifest");
  return {manifest:{...structuredClone(input),schemaVersion:1,randomAlgorithm,runtimeVersion:process.version,initialStateHash:digest(initial)},initial:structuredClone(initial),steps:[]};
}
function validateManifest(record:ReplayRecord,engineVersion:string):void {
  const m=record.manifest;
  if(m.schemaVersion!==1||m.rulesBaseline!=="D107"||m.randomAlgorithm!==randomAlgorithm||m.engineVersion!==engineVersion||m.runtimeVersion!==process.version)throw new Error("Replay version mismatch; explicit migration required");
  if(digest(record.initial)!==m.initialStateHash)throw new Error("Initial state hash mismatch");
}
function lastState(record:ReplayRecord):KernelState{return record.steps.at(-1)?.state??record.initial;}
function execute(state:KernelState,command:KernelCommand):{state:KernelState;result:"advanced"|"stopped";reason?:string}{
  switch(command.kind){
    case "start":return {state:startAction(state,command.spec),result:"advanced"};
    case "interrupt":return {state:interruptAction(state,command.spec),result:"advanced"};
    case "cancel":return {state:cancelAction(state,command.actor),result:"advanced"};
    case "advance":{const r=advanceKernel(state,command.target);return r.kind==="stopped"?{state:r.state,result:"stopped",reason:r.reason}:{state:r.state,result:"advanced"};}
  }
}
function validateSamples(seed:string,samples:readonly RandomReceipt[]):void {
  for(const sample of samples)if(digest(sample)!==digest(normalSample(seed,sample.context)))throw new Error("Random receipt mismatch");
}
function appendVerified(record:ReplayRecord,command:KernelCommand,samples:readonly RandomReceipt[]):ReplayRecord {
  const previous=lastState(record), outcome=execute(previous,command);
  validateSamples(record.manifest.seed,samples);
  const step={sequence:record.steps.length,previousHash:record.steps.at(-1)?.hash??digest(record.manifest),command:structuredClone(command),
    result:outcome.result,...(outcome.reason===undefined?{}:{reason:outcome.reason}),events:structuredClone(outcome.state.log.slice(previous.log.length)),
    samples:structuredClone(samples),state:structuredClone(outcome.state),stateHash:digest(outcome.state)};
  return {...record,steps:[...record.steps,{...step,hash:digest(step)}]};
}
/** Verify full record before appending. A hash chain detects inconsistency, not malicious rewriting by an authorized writer. */
export function appendCommand(record:ReplayRecord,command:KernelCommand,samples:readonly RandomReceipt[]=[],engineVersion=record.manifest.engineVersion):ReplayRecord {
  replayRecorded(record,engineVersion);
  return appendVerified(record,command,samples);
}
/** Recorded-event playback restores committed snapshots without re-running mechanics. */
export function replayRecorded(record:ReplayRecord,engineVersion:string):KernelState {
  validateManifest(record,engineVersion);
  let previousHash=digest(record.manifest),previous=record.initial;
  for(const [i,step] of record.steps.entries()){
    const {hash,...body}=step;
    if(step.sequence!==i||step.previousHash!==previousHash||digest(body)!==hash||digest(step.state)!==step.stateHash)throw new Error("Recorded step integrity mismatch");
    if(digest(step.state.log.slice(0,previous.log.length))!==digest(previous.log)||digest(step.state.log.slice(previous.log.length))!==digest(step.events))throw new Error("Recorded event continuity mismatch");
    validateSamples(record.manifest.seed,step.samples);
    previous=step.state;previousHash=hash;
  }
  return structuredClone(previous);
}
/** Re-execution compares command-derived state/events and samples to recorded results. */
export function reexecute(record:ReplayRecord,engineVersion:string):KernelState {
  const recorded=replayRecorded(record,engineVersion);
  let rebuilt:ReplayRecord={manifest:structuredClone(record.manifest),initial:structuredClone(record.initial),steps:[]};
  for(const step of record.steps){
    rebuilt=appendVerified(rebuilt,step.command,step.samples);
    if(rebuilt.steps.at(-1)?.hash!==step.hash)throw new Error("Deterministic re-execution diverged");
  }
  if(digest(lastState(rebuilt))!==digest(recorded))throw new Error("Final state mismatch");
  return structuredClone(recorded);
}
/** Only explicitly adjudicated observer-facing payloads enter this projection.
 * Never derive visibility from authoritative event IDs, truth or sample receipts.
 * The caller is responsible for constructing safe messages under D105. */
export interface ObserverMessage {
  readonly audience:readonly string[];readonly time:Tick;readonly text:string;
}
export function observerHistory(messages:readonly ObserverMessage[],observerId:string):readonly {time:Tick;text:string}[]{
  if(!observerId)throw new Error("Observer identity required");
  return messages.filter(m=>m.audience.includes(observerId)).map(m=>({time:m.time,text:m.text}));
}
