/** D40–41/D53/D98–99 reference noncombat progress and objective accounting. */
import {resolveAction,type ResolutionRequest,type ResolutionResult,type Outcome} from "./resolution.js";
import {debitResource,type ResourcePool} from "./resources.js";
import type {ActionSpec,KernelState,Tick} from "./kernel.js";
import {digest} from "./replay.js";
function nn(n:number):number{if(!Number.isFinite(n)||n<0)throw new RangeError("Expected nonnegative finite quantity");return n;}
function pos(n:number):number{if(nn(n)===0)throw new RangeError("Expected positive quantity");return n;}
function tick(n:number):number{if(!Number.isSafeInteger(n)||n<0)throw new RangeError("Unsupported integer microsecond quantity");return n;}
function id(s:string):void{if(!s||Object.hasOwn(Object.prototype,s))throw new Error("Invalid identity");}
export interface WorkState {readonly id:string;readonly required:number;readonly completed:number;readonly unit:string}
function validateWork(w:WorkState):void{id(w.id);id(w.unit);pos(w.required);if(nn(w.completed)>w.required)throw new RangeError("Work exceeds requirement");}
export function remainingHours(w:WorkState,unitsPerHour:number,conditionMultiplier:number):number{
 validateWork(w);return nn((w.required-w.completed)/pos(pos(unitsPerHour)*pos(conditionMultiplier)));
}
export interface WorkPlan {readonly action:ActionSpec;readonly initial:WorkState;readonly unitsPerHour:number;readonly conditionMultiplier:number}
export function planWork(actionId:string,actor:string,work:WorkState,unitsPerHour:number,conditionMultiplier:number,duration:Tick,costs:ActionSpec["milestones"]=[]):WorkPlan{
 id(actionId);id(actor);validateWork(work);pos(unitsPerHour);pos(conditionMultiplier);
 if(tick(duration)===0||work.completed===work.required)throw new Error("No unfinished positive-duration work");
 if(costs.some(m=>m.kind!=="cost"))throw new Error("Only explicit cost milestones supported");
 const maxDuration=remainingHours(work,unitsPerHour,conditionMultiplier)*3.6e9;
 if(!Number.isFinite(maxDuration)||duration>maxDuration)throw new Error("Work plan exceeds remaining progress; conversion or post-completion policy required");
 return {action:{id:actionId,actor,duration,milestones:structuredClone(costs)},initial:{...work},unitsPerHour,conditionMultiplier};
}
/** Derive progress from committed action progress, not wall time or repeated updates.
 * For cancellation this retains completed work under the reference retention policy. */
export function workFromKernel(plan:WorkPlan,state:KernelState):WorkState{
 validateWork(plan.initial);const action=Object.hasOwn(state.actions,plan.action.id)?state.actions[plan.action.id]:undefined;
 if(!action)return {...plan.initial};
 if(digest(action.spec)!==digest(plan.action))throw new Error("Work action mismatch");
 const progress=tick(action.progress);if(progress>plan.action.duration)throw new Error("Invalid work progress");
 return {...plan.initial,completed:Math.min(plan.initial.required,plan.initial.completed+progress/3.6e9*plan.unitsPerHour*plan.conditionMultiplier)};
}
export interface TaskEffect{readonly workGain:number;readonly cost:number}
export type TaskAttemptResult =
 | {readonly kind:"committed";readonly work:WorkState;readonly pool:ResourcePool;readonly resolution:ResolutionResult;readonly effect:TaskEffect}
 | {readonly kind:"stopped";readonly reason:string;readonly work:WorkState;readonly pool:ResourcePool};
export interface TaskAttempt {readonly id:string;readonly resolution:ResolutionRequest;readonly effects:Readonly<Partial<Record<Outcome,TaskEffect>>>;readonly policyId:string}
/** Explicit task-specific outcomes, never a universal category multiplier.
 * Mechanical/social feasibility is adjudicated before this reference transaction. */
export function applyTaskAttempt(work:WorkState,pool:ResourcePool,attempt:TaskAttempt):TaskAttemptResult{
 validateWork(work);id(attempt.id);id(attempt.policyId);
 const resolution=resolveAction(attempt.resolution);
 const stop=(reason:string):TaskAttemptResult=>({kind:"stopped",reason,work:{...work},pool:{...pool}});
 if(resolution.kind==="impossible")return stop(resolution.reason);
 const effect=attempt.effects[resolution.outcome];
 if(!effect)return stop("Task-specific outcome effect unresolved");
 nn(effect.workGain);nn(effect.cost);const debit=debitResource(pool,effect.cost);
 if(debit.kind!=="paid")return stop("Task cost unaffordable; failure policy unresolved");
 return {kind:"committed",work:{...work,completed:Math.min(work.required,nn(work.completed+effect.workGain))},pool:debit.pool,resolution,effect:{...effect}};
}
export interface TimingInput {readonly deadline:Tick;readonly duration:Tick;readonly extension?:{readonly amount:Tick;readonly effectiveAt:Tick;readonly validity:"established"|"failed"|"unknown"}}
export type TimingResult={readonly kind:"assessed";readonly slack:number;readonly hypotheticalExtendedSlack:number;readonly extensionCredited:Tick;readonly timingFeasible:boolean}|{readonly kind:"unresolved";readonly reason:string;readonly originalSlack:number;readonly hypotheticalExtendedSlack:number};
/** D99/CAL-001: only a valid extension taking effect before both original collapse and completion is credited. */
export function assessTiming(input:TimingInput):TimingResult{
 const deadline=tick(input.deadline),duration=tick(input.duration),extension=input.extension;
 const amount=tick(extension?.amount??0),hypotheticalExtendedSlack=tick(deadline+amount)-duration,originalSlack=deadline-duration;
 if(extension){tick(extension.effectiveAt);
  if(amount>0&&extension.validity!=="failed"&&extension.effectiveAt<=duration&&extension.effectiveAt<=deadline&&(extension.validity==="unknown"||extension.effectiveAt===deadline||extension.effectiveAt===duration))
   return {kind:"unresolved",reason:"Extension validity or exact-boundary order unresolved",originalSlack,hypotheticalExtendedSlack};
 }
 const extensionCredited=extension&&extension.validity==="established"&&extension.effectiveAt<deadline&&extension.effectiveAt<duration?amount:0;
 const slack=deadline+extensionCredited-duration;
 return {kind:"assessed",slack,hypotheticalExtendedSlack,extensionCredited,timingFeasible:slack>=0};
}
export interface ObjectiveDefinition {readonly id:string;readonly intrinsicXp:number;readonly rewardPolicyId:string}
export interface Accomplishment {readonly encounterId:string;readonly objectiveId:string;readonly outcome:"achieved"|"not-achieved"|"unresolved";readonly participants:readonly string[];readonly adjudicationId:string}
export interface AwardReceipt {readonly encounterId:string;readonly objectiveId:string;readonly participant:string;readonly xp:number;readonly rewardPolicyId:string;readonly adjudicationId:string}
export interface RewardLedger {readonly balances:Readonly<Record<string,number>>;readonly receipts:readonly AwardReceipt[]}
/** D40: each participating member receives equal intrinsic XP, not a divided pool.
 * Whole XP reference accounting; eligibility and actual achievement must be established by host. */
export function awardObjective(ledger:RewardLedger,objective:ObjectiveDefinition,accomplishment:Accomplishment):RewardLedger{
 id(objective.id);id(objective.rewardPolicyId);id(accomplishment.encounterId);id(accomplishment.adjudicationId);tick(objective.intrinsicXp);
 if(accomplishment.objectiveId!==objective.id)throw new Error("Objective identity mismatch");
 if(accomplishment.outcome==="unresolved")throw new Error("Objective success unresolved");
 if(accomplishment.outcome!=="achieved")return structuredClone(ledger);
 const participants=[...accomplishment.participants].sort();
 if(!participants.length||new Set(participants).size!==participants.length)throw new Error("Unique participating members required");
 for(const p of participants)id(p);
 const existing=ledger.receipts.filter(r=>r.encounterId===accomplishment.encounterId&&r.objectiveId===objective.id);
 if(existing.length){
  if(existing.length!==participants.length||new Set(existing.map(r=>r.participant)).size!==participants.length||existing.some(r=>!participants.includes(r.participant)||r.xp!==objective.intrinsicXp||r.rewardPolicyId!==objective.rewardPolicyId||r.adjudicationId!==accomplishment.adjudicationId))throw new Error("Conflicting already-recorded objective award");
  return structuredClone(ledger);
 }
 const balances={...ledger.balances},receipts=[...ledger.receipts];
 for(const p of participants){
  const balance=tick(balances[p]??0);balances[p]=tick(balance+objective.intrinsicXp);
  receipts.push({encounterId:accomplishment.encounterId,objectiveId:objective.id,participant:p,xp:objective.intrinsicXp,rewardPolicyId:objective.rewardPolicyId,adjudicationId:accomplishment.adjudicationId});
 }
 return {balances,receipts};
}
