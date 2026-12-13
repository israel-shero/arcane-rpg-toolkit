/** D99 nominal ruin prototype. Synthetic scene details are deliberately fixture-only;
 * the pinned design supplies approach durations, not a complete encounter or reward. */
import {createKernel,type ActionSpec,type Tick} from "./kernel.js";
import {createCombat,type CombatBinding} from "./combat.js";
import {beginCombatReplay,reexecuteCombat,type CombatRecord} from "./combat-replay.js";
import {EncounterHost,type Choice,type DecisionView} from "./runner.js";
import {planMovement,positionFromKernel,type MovementPlan} from "./spatial.js";
import {planWork,workFromKernel,applyTaskAttempt,assessTiming,awardObjective,type WorkPlan,type RewardLedger} from "./noncombat.js";
import {digest} from "./replay.js";

export type Approach="fight"|"distract"|"passage"|"stabilize";
export type RuinChoice=Approach|"continue"|"withdraw";
type Route={readonly id:Approach;readonly label:string;readonly durationSeconds:number;readonly preparation?:WorkPlan;readonly final:ActionSpec;readonly movement?:MovementPlan};
const seconds=(n:number):Tick=>n*1e6;
const ACTOR="leader",OBSERVER="player";
const policy="D99-nominal-ruin-fixture-v1";
const origin={x:0,y:0,z:0};
const prep=(name:string,duration:number,poolId:string,cost:number):WorkPlan=>planWork(name,ACTOR,{id:name+"-work",required:duration,completed:0,unit:"fixture-work"},3600,1,seconds(duration),[{id:"pay",at:seconds(duration),kind:"cost",poolId,amount:cost}]);
const fight=(id:string):ActionSpec=>({id,actor:ACTOR,duration:seconds(80),milestones:[{id:"effort",at:seconds(80),kind:"cost",poolId:"stamina",amount:5}]});
const distractMove=planMovement("cross-distracted",ACTOR,origin,[{to:{x:25,y:0,z:0},speedMetresPerSecond:1}]);
const passageMove=planMovement("cross-passage",ACTOR,origin,[{to:{x:30,y:0,z:0},speedMetresPerSecond:1}]);
const routes:readonly Route[]=[
 {id:"fight",label:"Confront the guardian (estimated 80 s; deadline risk)",durationSeconds:80,final:fight("fight")},
 {id:"distract",label:"Distract the guardian (estimated 35 s)",durationSeconds:35,preparation:prep("distract",10,"stamina",3),final:distractMove.action,movement:distractMove},
 {id:"passage",label:"Investigate the passage clue (estimated 45 s)",durationSeconds:45,preparation:prep("investigate",15,"stamina",1),final:passageMove.action,movement:passageMove},
 {id:"stabilize",label:"Stabilize the ruin, then confront the guardian (estimated 100 s)",durationSeconds:100,preparation:prep("stabilize",20,"mana",5),final:fight("fight-stabilized")}
];
const bindings:CombatBinding[]=["fight","fight-stabilized"].map(actionId=>({actionId,eventKind:"complete",effect:{id:actionId+"-guardian-defeat",kind:"attack",targetHp:"guardian-hp",components:[{amount:20,origin:"martial",mechanism:"physical"}]}}));
const pool=(id:string,capacity:number)=>({id,unit:"fixture-points",capacity,balance:capacity});
function fresh():CombatRecord {
 return beginCombatReplay(createCombat(createKernel([pool("mana",100),pool("stamina",100),pool("health",100),pool("guardian-hp",20)])),bindings,
  {engineVersion:"m4-ruin-reference-v1",rulesBaseline:"D107",calibrationId:"D99-reference",contentId:"ruin-synthetic-v1",policyIds:[policy,"nominal-fixture-only","disjoint-reference-commands"],seed:"ruin-nominal"});
}
export interface RuinView {
 readonly timeSeconds:number;readonly deadlineSeconds:number;readonly message:string;
 readonly options:readonly {id:string;label:string}[];readonly resources:DecisionView["resources"];
 readonly outcome:"in-progress"|"rescued"|"collapsed"|"withdrawn"|"unresolved";
 readonly awardXp:number;
}
interface Trace {readonly choice:RuinChoice;readonly time:Tick;readonly outcome:RuinView["outcome"];readonly workCompleted?:number;readonly checkOutcome?:number}
export interface RuinRecord {
 readonly policyId:string;readonly choices:readonly RuinChoice[];readonly trace:readonly Trace[];
 readonly combat:CombatRecord;readonly ledger:RewardLedger;readonly outcome:RuinView["outcome"];
 readonly deadline:Tick;readonly route?:Approach;
}
/** Headless player-facing façade; only the trusted test/GM export includes hidden state. */
export class RuinSession {
 #host:EncounterHost;
 #route:Route|undefined;
 #phase:"approach"|"commit"|"done"="approach";
 #deadline=seconds(60);
 #outcome:RuinView["outcome"]="in-progress";
 #message="The ruin is collapsing. A guardian blocks the direct route. You have an estimated 60 seconds. You notice a possible side passage and unstable supports.";
 #choices:RuinChoice[]=[];
 #trace:Trace[]=[];
 #ledger:RewardLedger={balances:{leader:0,companion:0},receipts:[]};
 constructor(){
  const choices=routes.map(r=>({id:r.id,label:r.label,command:{kind:"start" as const,spec:r.preparation?.action??r.final}}));
  this.#host=this.#decision(fresh(),"approach",choices,[]);
 }
 #record():CombatRecord{return this.#host.exportRecord();}
 #state(){const r=this.#record();return r.steps.at(-1)?.snapshot??r.initial;}
 #decision(record:CombatRecord,name:string,choices:readonly Choice[],movementPlans:readonly MovementPlan[]):EncounterHost{
  const time=(record.steps.at(-1)?.snapshot??record.initial).kernel.time;
  const host=new EncounterHost(record,{observers:[{id:OBSERVER,actor:ACTOR,resourceIds:["health","mana","stamina"],movementPlans}],opportunities:[{id:name,observer:OBSERVER,opens:time,closes:time,choices}],messages:[]});
  host.advance(time,20);return host;
 }
 view():RuinView {
  const v=this.#host.view(OBSERVER);
  return {timeSeconds:v.time/1e6,deadlineSeconds:this.#deadline/1e6,message:this.#message,options:this.#phase==="done"?[]:(v.decision?.options??[]).map(c=>({id:c.id,label:c.label})),resources:v.resources,outcome:this.#outcome,awardXp:this.#ledger.balances.leader??0};
 }
 choose(choice:RuinChoice):RuinView {
  if(this.#phase==="done")throw new Error("Encounter already ended");
  if(!this.view().options.some(o=>o.id===choice))throw new Error("Unavailable choice");
  const stage=this.#phase,time=this.#state().kernel.time;
  this.#host.submit(OBSERVER,stage,choice);this.#choices.push(choice);
  if(this.#host.view(OBSERVER).status==="stopped"){this.#end("unresolved","The selected action requires adjudication.");this.#trace.push({choice,time,outcome:this.#outcome});return this.view();}
  if(stage==="approach"){
   const route=routes.find(r=>r.id===choice)!;this.#route=route;
   if(route.preparation){
    const plan=route.preparation;
    this.#host.advance(Math.min(time+plan.action.duration,this.#deadline),30);
    const state=this.#state();
    const work=workFromKernel(plan,state.kernel);
    if(this.#host.view(OBSERVER).status==="stopped"){this.#end("unresolved","Preparation stopped for adjudication.");}
    else if(work.completed!==work.required){this.#end("collapsed","The ruin collapses before preparation is complete.");}
    else{
     // D87 nominal fixture only: no random outcome is claimed; the obstacle's
     // category-2 effect is explicitly supplied and feasibility is adjudicated.
     const quantity={base:1,absolute:0,multiplier:1};
     const check=applyTaskAttempt(work,state.kernel.pools.stamina!,{id:route.id+"-check",policyId:policy,resolution:{kind:"positive-ratio",competence:quantity,difficulty:quantity,normalSample:0,calibration:{thresholds:[-.6,-.2,.2,.6],sigma:0,boundaryPolicy:"half-open-reference"}},effects:{2:{workGain:0,cost:0}}});
     if(check.kind!=="committed"){this.#end("unresolved","Preparation outcome requires adjudication.");}
     else{
      if(route.id==="stabilize"){
       const timing=assessTiming({deadline:seconds(60),duration:seconds(100),extension:{amount:seconds(50),effectiveAt:state.kernel.time,validity:"established"}});
       if(timing.kind!=="assessed"||timing.extensionCredited!==seconds(50)){this.#end("unresolved","Deadline extension requires adjudication.");}
       else this.#deadline=seconds(60)+timing.extensionCredited;
      }
      if(this.#outcome==="in-progress"){
       this.#phase="commit";
       this.#message=route.id==="stabilize"?"The supports hold; the estimated deadline is extended to 110 seconds. Fight or withdraw.":route.id==="distract"?"The guardian is distracted. Cross now or withdraw.":"You found an accessible passage. Cross now or withdraw.";
       this.#host=this.#decision(this.#record(),"commit",[{id:"continue",label:route.id==="stabilize"?"Confront the guardian":"Cross toward the objective",command:{kind:"start",spec:route.final}},{id:"withdraw",label:"Withdraw safely"}],route.movement?[route.movement]:[]);
      }
     }
     this.#trace.push({choice,time,outcome:this.#outcome,workCompleted:work.completed,...(check.kind==="committed"&&check.resolution.kind!=="impossible"?{checkOutcome:check.resolution.outcome}:{})});
     return this.view();
    }
    this.#trace.push({choice,time,outcome:this.#outcome,workCompleted:work.completed});return this.view();
   }
   this.#finishRoute(route,time);
  }else if(choice==="withdraw"){this.#end("withdrawn","You abandon the rescue and withdraw.");}
  else{this.#finishRoute(this.#route!,time);}
  this.#trace.push({choice,time,outcome:this.#outcome});return this.view();
 }
 #finishRoute(route:Route,start:Tick):void{
  const finish=start+route.final.duration;
  // At exact collapse equality the ordering policy remains unresolved.
  const end=Math.min(finish,this.#deadline);
  this.#host.advance(end,40);
  if(this.#host.view(OBSERVER).status==="stopped"){this.#end("unresolved","The action requires adjudication.");return;}
  if(finish===this.#deadline){this.#end("unresolved","Completion and collapse coincide; ordering is unresolved.");return;}
  if(finish>this.#deadline){this.#end("collapsed","The ruin collapses before the rescue is complete.");return;}
  const state=this.#state(),action=state.kernel.actions[route.final.id];
  if(!action||action.status!=="completed"){this.#end("unresolved","Action completion was not established.");return;}
  // The reference scene explicitly authorizes these accomplishment conditions.
  // Fight requires actual guardian depletion; avoidance requires completed movement.
  const accomplished=route.movement?digest(positionFromKernel(route.movement,state.kernel))===digest(route.movement.segments.at(-1)!.to):state.kernel.pools["guardian-hp"]?.balance===0;
  if(!accomplished){this.#end("unresolved","Objective requirements are not established.");return;}
  this.#ledger=awardObjective(this.#ledger,{id:"rescue",intrinsicXp:100,rewardPolicyId:policy},{encounterId:"ruin-reference",objectiveId:"rescue",outcome:"achieved",participants:["leader","companion"],adjudicationId:policy+"-rescue"});
  this.#end("rescued","The rescue succeeds. Both participating party members earn 100 reference XP.");
 }
 #end(outcome:Exclude<RuinView["outcome"],"in-progress">,message:string):void{
  this.#phase="done";this.#outcome=outcome;this.#message=message;
  if(this.#host.view(OBSERVER).status==="running")this.#host.finish();
 }
 /** Trusted GM/test export: contains authoritative state, not a player response. */
 exportRecord():RuinRecord{return {policyId:policy,choices:[...this.#choices],trace:structuredClone(this.#trace),combat:this.#record(),ledger:structuredClone(this.#ledger),outcome:this.#outcome,deadline:this.#deadline,...(this.#route?{route:this.#route.id}:{})};}
}
export function replayRuin(record:RuinRecord):RuinRecord {
 if(record.policyId!==policy)throw new Error("Ruin fixture version mismatch");
 reexecuteCombat(record.combat,record.combat.manifest.engineVersion);
 const session=new RuinSession();for(const choice of record.choices)session.choose(choice);
 const rebuilt=session.exportRecord();
 if(digest(rebuilt)!==digest(record))throw new Error("Ruin replay divergence");
 return rebuilt;
}
