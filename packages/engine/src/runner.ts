/** D105 representative host-side headless command runner.
 * Trusted host config is private; callers receive only explicit observer projections.
 * Authenticated observer identity must be supplied by the host, not inferred from user text. */
import {appendCombatCommand,playbackCombat,type CombatRecord} from "./combat-replay.js";
import {observerHistory,type ObserverMessage,type KernelCommand} from "./replay.js";
import {consolidateWindows,type ReactionWindow} from "./observer.js";
import {positionFromKernel,type MovementPlan,type Point} from "./spatial.js";
import type {Tick} from "./kernel.js";

type ChoiceCommand=Exclude<KernelCommand,{kind:"advance"}>;
export interface Choice {
 readonly id:string;readonly label:string;readonly warning?:string;
 readonly command?:ChoiceCommand;
}
export interface Opportunity {
 readonly id:string;readonly observer:string;readonly opens:Tick;readonly closes:Tick;readonly choices:readonly Choice[];
}
export interface ObserverConfig {readonly id:string;readonly actor:string;readonly resourceIds:readonly string[];readonly movementPlans:readonly MovementPlan[]}
export interface HostConfig {
 readonly observers:readonly ObserverConfig[];
 readonly opportunities:readonly Opportunity[];
 readonly messages:readonly ObserverMessage[];
}
export interface DecisionView {
 readonly time:Tick;readonly messages:readonly {time:Tick;text:string}[];
 readonly resources:readonly {id:string;balance:number;capacity:number}[];
 readonly positions:readonly {actionId:string;position:Point}[];
 readonly decision?:{readonly id:string;readonly options:readonly {id:string;label:string;warning?:string}[];readonly submitted:boolean};
 readonly status:"running"|"waiting"|"stopped"|"finished";
}
interface Barrier {readonly time:Tick;readonly groups:readonly Opportunity[]}
function validTick(t:Tick):void{if(!Number.isSafeInteger(t)||t<0)throw new RangeError("Invalid host tick");}
function actorOf(c:ChoiceCommand):string{return c.kind==="cancel"?c.actor:c.spec.actor;}
function safeId(s:string):void{if(!s||Object.hasOwn(Object.prototype,s))throw new Error("Invalid host identifier");}
/** For static compatible windows, consolidate per observer. Multiple choices within one
 * observer's consolidated barrier are supplied as independent opportunity groups;
 * simultaneous overlapping commands by that actor require adjudication, not precedence. */
export class EncounterHost {
 #record:CombatRecord;
 readonly #config:HostConfig;
 readonly #observers:Map<string,ObserverConfig>;
 readonly #barriers:Barrier[];
 #barrierIndex=0;
 #pending=new Map<string,string>();
 #status:DecisionView["status"]="running";
 #standing=new Map<string,Map<string,string>>();
 constructor(record:CombatRecord,config:HostConfig){
  this.#record=structuredClone(record);const state=playbackCombat(record,record.manifest.engineVersion);
  this.#config=structuredClone(config);
  this.#observers=new Map(this.#config.observers.map(o=>[o.id,o]));
  if(this.#observers.size!==config.observers.length||new Set(config.observers.map(o=>o.actor)).size!==config.observers.length)throw new Error("Duplicate observer or actor");
  const opportunities=new Map<string,Opportunity>();
  for(const observer of this.#config.observers){safeId(observer.id);safeId(observer.actor);for(const id of observer.resourceIds)if(!Object.hasOwn(state.kernel.pools,id))throw new Error("Invalid resource authorization");for(const p of observer.movementPlans)if(p.action.actor!==observer.actor)throw new Error("Unauthorized movement plan");}
  for(const o of this.#config.opportunities){
   safeId(o.id);validTick(o.opens);validTick(o.closes);
   const observer=this.#observers.get(o.observer);
   if(!observer||o.opens<state.kernel.time||o.closes<o.opens||opportunities.has(o.id)||!o.choices.length)throw new Error("Invalid decision opportunity");
   const ids=new Set<string>();
   for(const c of o.choices){safeId(c.id);if(ids.has(c.id)||!c.label)throw new Error("Invalid choice");ids.add(c.id);if(c.command&&actorOf(c.command)!==observer.actor)throw new Error("Unauthorized choice actor");}
   opportunities.set(o.id,o);
  }
  const times=new Map<Tick,Opportunity[]>();
  for(const observer of this.#config.observers){
   const windows:ReactionWindow[]=this.#config.opportunities.filter(o=>o.observer===observer.id).map(o=>({id:o.id,opens:o.opens,closes:o.closes}));
   for(const group of consolidateWindows(windows)){
    const list=times.get(group.time)??[];list.push(...group.ids.map(id=>opportunities.get(id)!));times.set(group.time,list);
   }
  }
  this.#barriers=[...times].sort(([a],[b])=>a-b).map(([time,groups])=>({time,groups:groups.sort((a,b)=>a.id.localeCompare(b.id))}));
 }
 #state(){return this.#record.steps.at(-1)?.snapshot??this.#record.initial;}
 #observer(id:string):ObserverConfig{const o=this.#observers.get(id);if(!o)throw new Error("Unknown authenticated observer");return o;}
 #current():Barrier|undefined{return this.#barriers[this.#barrierIndex];}
 /** Host-only advancement. Hidden intermediate event times are never sent as notifications.
  * Stop at the next decision boundary even if a later target is requested. */
 advance(target:Tick,maxSteps:number):void{
  validTick(target);if(!Number.isSafeInteger(maxSteps)||maxSteps<1)throw new Error("Invalid step limit");
  if(this.#status==="waiting"||this.#status==="stopped"||this.#status==="finished")return;
  if(target<this.#state().kernel.time)throw new Error("Cannot reverse host time");
  const barrier=this.#current(),end=Math.min(target,barrier?.time??target);
  for(let i=0;i<maxSteps;i++){
   this.#record=appendCombatCommand(this.#record,{kind:"advance",target:end});
   const last=this.#record.steps.at(-1)!;
   if(last.result==="stopped"){this.#status="stopped";return;}
   if(last.snapshot.kernel.time===end){
    if(barrier&&end===barrier.time){
     this.#status="waiting";
     for(const group of barrier.groups){const choice=this.#standing.get(group.observer)?.get(group.id);if(choice!==undefined)this.#pending.set(group.id,choice);}
     this.#commitIfReady();
    }
    return;
   }
  }
  throw new Error("Explicit host step limit exceeded");
 }
 /** Trusted host calls finish at an adjudicated encounter boundary, not simply after last prompt. */
 finish():void{if(this.#status!=="running")throw new Error("Cannot finish active decision or unresolved encounter");this.#status="finished";}
 view(observerId:string):DecisionView{
  const observer=this.#observer(observerId),state=this.#state(),time=state.kernel.time;
  const group=this.#status==="waiting"?this.#current()?.groups.find(g=>g.observer===observerId&&!this.#pending.has(g.id))??this.#current()?.groups.find(g=>g.observer===observerId):undefined;
  const resources=observer.resourceIds.map(id=>{const p=state.kernel.pools[id]!;return {id,balance:p.balance,capacity:p.capacity};});
  const positions=observer.movementPlans.map(p=>({actionId:p.action.id,position:positionFromKernel(p,state.kernel)}));
  // A nonparticipant does not learn that another observer has a decision barrier.
  const status=this.#status==="waiting"&&!group?"running":this.#status;
  return {time,messages:observerHistory(this.#config.messages.filter(m=>m.time<=time),observerId),resources,positions,status,...(group?{decision:{id:group.id,options:group.choices.map(c=>({id:c.id,label:c.label,...(c.warning===undefined?{}:{warning:c.warning})})),submitted:this.#pending.has(group.id)}}:{})};
 }
 /** Explicit, editable standing instructions restricted to a particular already-authorized opportunity. */
 setStanding(observerId:string,opportunityId:string,choiceId:string|null):void{
  this.#observer(observerId);const o=this.#config.opportunities.find(g=>g.id===opportunityId&&g.observer===observerId);
  if(!o||this.#pending.has(o.id))throw new Error("Unavailable standing instruction");
  if(choiceId!==null&&!o.choices.some(c=>c.id===choiceId))throw new Error("Unauthorized choice");
  const map=this.#standing.get(observerId)??new Map<string,string>();if(choiceId===null)map.delete(opportunityId);else map.set(opportunityId,choiceId);this.#standing.set(observerId,map);
 }
 submit(observerId:string,opportunityId:string,choiceId:string):void{
  this.#observer(observerId);
  const group=this.#status==="waiting"?this.#current()?.groups.find(g=>g.id===opportunityId&&g.observer===observerId):undefined;
  if(!group||this.#pending.has(group.id)||!group.choices.some(c=>c.id===choiceId))throw new Error("Unavailable decision or choice");
  this.#pending.set(group.id,choiceId);this.#commitIfReady();
 }
 #commitIfReady():void{
  const barrier=this.#current();if(!barrier||barrier.groups.some(g=>!this.#pending.has(g.id)))return;
  const commands=barrier.groups.flatMap(g=>{const choice=g.choices.find(c=>c.id===this.#pending.get(g.id))!;return choice.command?[choice.command]:[];});
  // Only disjoint actors with no initiation milestone may use this reference batch.
  // Conflicting actions/initial shared effects require an explicit simultaneous policy.
  if(new Set(commands.map(actorOf)).size!==commands.length||commands.some(c=>c.kind!=="cancel"&&c.spec.milestones.some(m=>m.at===0))){
   this.#status="stopped";return;
  }
  // Check every command against the same state. Only if all pass, apply canonical
  // order to disjoint actor transitions (no same-time effects or resource debits).
  let draft=this.#record;
  try{
   for(const command of commands)appendCombatCommand(this.#record,command);
   for(const command of commands.sort((a,b)=>actorOf(a).localeCompare(actorOf(b))))draft=appendCombatCommand(draft,command);
  }catch{this.#status="stopped";return;}
  this.#record=draft;this.#pending.clear();this.#barrierIndex++;this.#status="running";
 }
 /** Trusted host export only, not a player API. Includes hidden state and commands. */
 exportRecord():CombatRecord{return structuredClone(this.#record);}
}
