/** D103/D106 representative combat command replay; reuses canonical state and random-context primitives. */
import {advanceCombat,type CombatBinding,type CombatState} from "./combat.js";
import {startAction,interruptAction,cancelAction,type Tick} from "./kernel.js";
import {digest,normalSample,randomAlgorithm,type ReplayManifest,type RandomReceipt,type KernelCommand} from "./replay.js";

type ManifestInput=Omit<ReplayManifest,"schemaVersion"|"randomAlgorithm"|"initialStateHash"|"runtimeVersion">;
export type CombatManifest=ReplayManifest & {readonly bindingHash:string};
export interface CombatStep {
  readonly sequence:number;readonly previousHash:string;readonly command:KernelCommand;
  readonly result:"advanced"|"stopped";readonly reason?:string;
  readonly samples:readonly RandomReceipt[];readonly snapshot:CombatState;readonly snapshotHash:string;readonly hash:string;
}
export interface CombatRecord {
  readonly manifest:CombatManifest;readonly initial:CombatState;
  readonly bindings:readonly CombatBinding[];readonly steps:readonly CombatStep[];
}
export function beginCombatReplay(initial:CombatState,bindings:readonly CombatBinding[],input:ManifestInput):CombatRecord {
  if(input.rulesBaseline!=="D107"||![input.engineVersion,input.calibrationId,input.contentId,input.seed].every(Boolean)||input.policyIds.some(x=>!x))throw new Error("Incomplete combat manifest");
  return {manifest:{...structuredClone(input),schemaVersion:1,randomAlgorithm,runtimeVersion:process.version,initialStateHash:digest(initial),bindingHash:digest(bindings)},initial:structuredClone(initial),bindings:structuredClone(bindings),steps:[]};
}
function last(record:CombatRecord):CombatState{return record.steps.at(-1)?.snapshot??record.initial;}
function validateSamples(seed:string,samples:readonly RandomReceipt[]):void {
  for(const sample of samples)if(digest(sample)!==digest(normalSample(seed,sample.context)))throw new Error("Combat random receipt mismatch");
}
function execute(state:CombatState,command:KernelCommand,bindings:readonly CombatBinding[]):{state:CombatState;result:"advanced"|"stopped";reason?:string}{
  const s=structuredClone(state);
  switch(command.kind){
    case "start":s.kernel=startAction(s.kernel,command.spec);break;
    case "interrupt":s.kernel=interruptAction(s.kernel,command.spec);break;
    case "cancel":s.kernel=cancelAction(s.kernel,command.actor);break;
    case "advance":{
      const r=advanceCombat(s,command.target,bindings);
      return r.kind==="stopped"?{state:r.state,result:"stopped",reason:r.reason}:{state:r.state,result:"advanced"};
    }
  }
  return {state:s,result:"advanced"};
}
function appendVerified(record:CombatRecord,command:KernelCommand,samples:readonly RandomReceipt[]):CombatRecord{
  validateSamples(record.manifest.seed,samples);
  const r=execute(last(record),command,record.bindings);
  const step={sequence:record.steps.length,previousHash:record.steps.at(-1)?.hash??digest(record.manifest),
    command:structuredClone(command),result:r.result,...(r.reason===undefined?{}:{reason:r.reason}),
    samples:structuredClone(samples),snapshot:structuredClone(r.state),snapshotHash:digest(r.state)};
  return {...record,steps:[...record.steps,{...step,hash:digest(step)}]};
}
export function playbackCombat(record:CombatRecord,engineVersion:string):CombatState{
  const m=record.manifest;
  if(m.schemaVersion!==1||m.engineVersion!==engineVersion||m.runtimeVersion!==process.version||m.rulesBaseline!=="D107"||m.randomAlgorithm!==randomAlgorithm)throw new Error("Combat replay version mismatch");
  if(digest(record.initial)!==m.initialStateHash||digest(record.bindings)!==m.bindingHash)throw new Error("Initial state or binding hash mismatch");
  let previous=record.initial,previousHash=digest(m);
  for(const [sequence,step] of record.steps.entries()){
    const {hash,...body}=step;
    if(step.sequence!==sequence||step.previousHash!==previousHash||digest(body)!==hash||digest(step.snapshot)!==step.snapshotHash)throw new Error("Combat snapshot integrity mismatch");
    validateSamples(m.seed,step.samples);
    if(digest(step.snapshot.kernel.log.slice(0,previous.kernel.log.length))!==digest(previous.kernel.log)||digest(step.snapshot.receipts.slice(0,previous.receipts.length))!==digest(previous.receipts))throw new Error("Combat event continuity mismatch");
    previous=step.snapshot;previousHash=hash;
  }
  return structuredClone(previous);
}
export function appendCombatCommand(record:CombatRecord,command:KernelCommand,samples:readonly RandomReceipt[]=[],engineVersion=record.manifest.engineVersion):CombatRecord{
  playbackCombat(record,engineVersion);
  return appendVerified(record,command,samples);
}
export function reexecuteCombat(record:CombatRecord,engineVersion:string):CombatState{
  const expected=playbackCombat(record,engineVersion);
  let rebuilt:CombatRecord={manifest:structuredClone(record.manifest),initial:structuredClone(record.initial),bindings:structuredClone(record.bindings),steps:[]};
  for(const step of record.steps){rebuilt=appendVerified(rebuilt,step.command,step.samples);if(rebuilt.steps.at(-1)?.hash!==step.hash)throw new Error("Combat re-execution divergence");}
  if(digest(last(rebuilt))!==digest(expected))throw new Error("Combat final state mismatch");
  return expected;
}
/** Advance a reference record through successive scheduled timestamps, stopping on unresolved policy. */
export function recordUntil(record:CombatRecord,target:Tick,maxSteps:number):CombatRecord{
  if(!Number.isSafeInteger(maxSteps)||maxSteps<1)throw new RangeError("Invalid explicit replay step limit");
  for(let i=0;i<maxSteps;i++){
    record=appendCombatCommand(record,{kind:"advance",target});
    const step=record.steps.at(-1)!;
    if(step.result==="stopped"||step.snapshot.kernel.time===target)return record;
  }
  throw new Error("Explicit replay step limit exceeded");
}
