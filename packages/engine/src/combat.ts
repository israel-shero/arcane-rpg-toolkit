/** D18/19/29/31/91/95 representative combat transaction layer. */
import { advanceKernel, type KernelState, type TimelineEvent, type Tick } from "./kernel.js";
import { debitResource, type ResourcePool } from "./resources.js";

export interface DamageComponent { readonly amount:number; readonly origin:string; readonly mechanism:string }
type Selector = { readonly origin?:string; readonly mechanism?:string };
export type DamageLayer =
  | (Selector & {readonly kind:"flat";readonly value:number})
  | (Selector & {readonly kind:"proportional";readonly value:number})
  | (Selector & {readonly kind:"absorption";readonly value:number});
function nn(value:number):number {if(!Number.isFinite(value)||value<0)throw new RangeError("Expected finite nonnegative combat quantity");return value;}
function validId(value:string):void {if(!/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(value)||Object.hasOwn(Object.prototype,value))throw new Error("Invalid combat identifier");}
function tick(value:number):number {if(!Number.isSafeInteger(value)||value<0)throw new RangeError("Invalid microsecond time");return value;}
/** Single-component D91 oracle in physically supplied layer order; no shared absorption implied. */
export function mitigateComponent(component:DamageComponent,layers:readonly DamageLayer[]):{remaining:number;absorbed:number}{
  let remaining=nn(component.amount),absorbed=0;
  if(!component.origin||!component.mechanism)throw new Error("Origin and mechanism required");
  for(const layer of layers){
    nn(layer.value);
    if(layer.kind==="proportional"&&layer.value>1)throw new RangeError("Resistance exceeds one");
    if((layer.origin!==undefined&&layer.origin!==component.origin)||(layer.mechanism!==undefined&&layer.mechanism!==component.mechanism))continue;
    if(layer.kind==="flat")remaining=Math.max(0,remaining-layer.value);
    else if(layer.kind==="proportional")remaining*=1-layer.value;
    else{const prevented=Math.min(remaining,layer.value);remaining-=prevented;absorbed+=prevented;}
  }
  return {remaining,absorbed};
}
export interface BarrierSpec {
  readonly id:string; readonly targetHp:string; readonly manaPool:string;
  readonly integrity:number; readonly duration:Tick; readonly maintenancePerSecond:number; readonly loadPerDamage:number;
}
interface Barrier extends BarrierSpec {readonly activated:Tick; readonly expires:Tick; remainingIntegrity:number; active:boolean}
export type CombatEffect =
  | {readonly id:string;readonly kind:"activate";readonly barrier:BarrierSpec}
  | {readonly id:string;readonly kind:"attack";readonly targetHp:string;readonly components:readonly DamageComponent[];readonly interception?:{readonly barrierId:string;readonly covered:boolean;readonly resistanceSufficient:boolean}};
export interface CombatReceipt {
  readonly time:Tick; readonly effectId:string;
  readonly kind:"activation"|"attack"|"expiry";
  readonly hpLoss?:number; readonly prevented?:number; readonly loadMana?:number;
}
export interface CombatBinding {
  readonly actionId:string;readonly eventKind:"effect"|"impact"|"complete";readonly milestoneId?:string;readonly effect:CombatEffect;
}
export interface CombatState {
  kernel:KernelState;barriers:Record<string,Barrier>;receipts:CombatReceipt[];
}
export type CombatResult={kind:"advanced";state:CombatState;batch:readonly TimelineEvent[]}|{kind:"stopped";state:CombatState;reason:string};
export function createCombat(kernel:KernelState):CombatState {return {kernel:structuredClone(kernel),barriers:{},receipts:[]};}
function pool(state:CombatState,id:string):ResourcePool {if(!Object.hasOwn(state.kernel.pools,id))throw new Error("Unknown combat resource "+id);return state.kernel.pools[id]!;}
function stop(state:CombatState,reason:string):CombatResult{return {kind:"stopped",state:structuredClone(state),reason};}
function activate(state:CombatState,spec:BarrierSpec):void {
  validId(spec.id);if(Object.hasOwn(state.barriers,spec.id))throw new Error("Duplicate barrier");
  pool(state,spec.targetHp);pool(state,spec.manaPool);
  nn(spec.integrity);nn(spec.maintenancePerSecond);nn(spec.loadPerDamage);tick(spec.duration);
  if(spec.duration===0)throw new Error("Zero-duration barrier policy unresolved");
  state.barriers[spec.id]={...spec,activated:state.kernel.time,expires:tick(state.kernel.time+spec.duration),remainingIntegrity:spec.integrity,active:true};
}
function reconcile(s:CombatState,effects:readonly CombatEffect[],bindings:readonly CombatBinding[]):string|undefined {
  const ordered=[...effects].sort((a,b)=>a.id.localeCompare(b.id));
  const ids=new Set<string>();
  for(const e of ordered){validId(e.id);if(ids.has(e.id))throw new Error("Duplicate combat effect");ids.add(e.id);}
  // D19 is the sole explicit exception: completed activation participates in this batch.
  for(const e of ordered)if(e.kind==="activate"){
    activate(s,e.barrier);s.receipts.push({time:s.kernel.time,effectId:e.id,kind:"activation"});
  }
  const hpLoss=new Map<string,number>(),load=new Map<string,number>(),integrity=new Map<string,number>();
  const add=(map:Map<string,number>,key:string,value:number)=>map.set(key,nn((map.get(key)??0)+value));
  for(const e of ordered)if(e.kind==="attack"){
    pool(s,e.targetHp);
    if(!e.components.length)throw new Error("No damage components");
    const total=e.components.reduce((sum,c)=>{if(!c.origin||!c.mechanism)throw new Error("Origin and mechanism required");return nn(sum+nn(c.amount));},0);
    let prevented=0,loadMana=0;
    if(e.interception){
      const barrierId=e.interception.barrierId;
      validId(barrierId);
      const b=Object.hasOwn(s.barriers,barrierId)?s.barriers[barrierId]:undefined;
      if(!b){
        // D95 protection requires deployment. A unique declared candidate that
        // has not deployed does not intercept; an invalid reference still stops.
        const declared=bindings.flatMap(binding=>binding.effect.kind==="activate"&&binding.effect.barrier.id===barrierId?[binding.effect.barrier]:[]);
        if(declared.length!==1||declared[0]!.targetHp!==e.targetHp)return "Unknown or mismatched barrier";
      }else if(b.targetHp!==e.targetHp)return "Unknown or mismatched barrier";
      if(b?.active&&b.expires===s.kernel.time)return "Unresolved simultaneous expiry and impact";
      if(b?.active&&b.expires>s.kernel.time&&e.interception.covered){
        if(!e.interception.resistanceSufficient)return "Unresolved defense resistance/failure behavior";
        prevented=total;loadMana=nn(total*b.loadPerDamage);
        add(integrity,b.id,prevented);add(load,b.manaPool,loadMana);
      }
    }
    add(hpLoss,e.targetHp,total-prevented);
    s.receipts.push({time:s.kernel.time,effectId:e.id,kind:"attack",hpLoss:total-prevented,prevented,loadMana});
  }
  for(const [key,value] of integrity)if(value>s.barriers[key]!.remainingIntegrity)return "Unresolved insufficient/shared barrier integrity";
  for(const [key,value] of load)if(debitResource(pool(s,key),value).kind!=="paid")return "Unresolved insufficient defensive load mana";
  for(const key of hpLoss.keys())if(load.has(key))return "Unresolved overlapping damage and defensive cost resource";
  // Commit only after all shared claims have been checked. HP depletion is not discretionary spending.
  for(const [key,value] of load)s.kernel.pools[key]=debitResource(pool(s,key),value).pool;
  for(const [key,value] of integrity)s.barriers[key]!.remainingIntegrity-=value;
  for(const [key,value] of hpLoss){const p=pool(s,key);s.kernel.pools[key]={...p,balance:Math.max(0,p.balance-value)};}
  return undefined;
}
/** One chronological batch with explicit effect bindings. Activation cost is a kernel milestone,
 * not a second debit. Maintenance is a continuous expenditure while the barrier is active.
 * Binding contents are pre-evaluated reference effects; spatial coverage and random outcomes are upstream. */
export function advanceCombat(state:CombatState,target:Tick,bindings:readonly CombatBinding[]):CombatResult {
  tick(target);if(target<state.kernel.time)throw new RangeError("Cannot reverse combat time");
  const input=structuredClone(state.kernel);
  const live=Object.values(state.barriers).filter(b=>b.active);
  const nextExpiry=live.reduce((t,b)=>Math.min(t,b.expires),target);
  for(const b of live){
    if(b.expires<input.time)throw new Error("Stale active barrier");
    const r=input.rates[b.manaPool]??{recoveryPerSecond:0,expenditurePerSecond:0};
    input.rates[b.manaPool]={...r,expenditurePerSecond:nn(r.expenditurePerSecond+b.maintenancePerSecond)};
  }
  const result=advanceKernel(input,nextExpiry);
  const s=structuredClone(state);s.kernel=result.state;s.kernel.rates=structuredClone(state.kernel.rates);
  if(result.kind==="stopped")return {kind:"stopped",state:s,reason:result.reason};
  const effects=result.batch.flatMap(event=>bindings.filter(b=>b.actionId===event.actionId&&b.eventKind===event.kind&&b.milestoneId===event.milestoneId).map(b=>b.effect));
  const failure=reconcile(s,effects,bindings);
  if(failure)return stop(state,failure);
  for(const b of Object.values(s.barriers).sort((a,b)=>a.id.localeCompare(b.id)))if(b.active&&b.expires===s.kernel.time){
    b.active=false;s.receipts.push({time:s.kernel.time,effectId:b.id,kind:"expiry"});
  }
  return {kind:"advanced",state:s,batch:result.batch};
}
