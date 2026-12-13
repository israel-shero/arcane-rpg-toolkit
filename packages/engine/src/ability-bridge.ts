/** D61/D92–93: versioned reference ability bridge, no universal attribute-to-property weights. */
import {abilityDefinitionSchema,abilityCalibrationSchema,abilityDevelopmentSchema,preparedAbilitySchema,type AbilityCalibration} from "../../schemas/src/abilities.js";
import {validateCatalog,validateDevelopment,validateCapabilities} from "../../schemas/src/foundations.js";
import {digest} from "./replay.js";
import type {ActionSpec} from "./kernel.js";
import type {CombatBinding} from "./combat.js";

function positive(n:number,name:string):number{
 if(!Number.isFinite(n)||n<=0)throw new RangeError("Expected positive "+name);return n;
}
function tick(n:number):number{
 if(!Number.isSafeInteger(n)||n<=0)throw new Error("Nonrepresentable positive microsecond duration; timing policy unresolved");return n;
}
type Ref={id:string;revision:number};
function same(a:Ref,b:Ref):boolean{return a.id===b.id&&a.revision===b.revision;}
function requireRef(a:Ref,b:Ref,name:string):void{if(!same(a,b))throw new Error(name+" revision mismatch");}
export interface AbilityBridgeInput{
 readonly definition:unknown;readonly calibration:unknown;readonly development:unknown;
 readonly configuration:unknown;readonly catalog:unknown;readonly character:unknown;readonly capabilities:unknown;
}
export interface OperatingProperties{
 readonly speed:number;readonly maxPower:number;readonly efficiency:number;
}
export interface OperatingPoint{
 readonly permanent:OperatingProperties;readonly effective:OperatingProperties;
 readonly power:number;readonly mana:number;readonly durationTicks:number;readonly rangeMetres:number;
 readonly definitionHash:string;readonly calibrationHash:string;readonly characterHash:string;
 readonly developmentHash:string;readonly configurationHash:string;readonly capabilityHash:string;
 readonly provenanceIds:readonly string[];
}
type PropertyModel=AbilityCalibration["speed"];
function property(model:PropertyModel,rank:number,values:Readonly<Record<string,number>>,normalizedIds:ReadonlySet<string>):number{
 const ids=new Set<string>();let log=Math.log(model.base)+Math.log1p(model.rankGain*rank);
 for(const dep of model.dependencies){
  if(ids.has(dep.attributeId)||!normalizedIds.has(dep.attributeId)||!Object.hasOwn(values,dep.attributeId))
   throw new Error("Invalid normalized property dependency "+dep.attributeId);
  ids.add(dep.attributeId);log+=dep.weight*Math.log(positive(values[dep.attributeId]!,"upstream capability"));
 }
 // Compute directly in the ordinary reference domain so exact tick fixtures are not
 // perturbed by unnecessary log/exp rounding; log domain catches overflow/underflow.
 positive(Math.exp(log),"property value");
 let result=model.base*(1+model.rankGain*rank);
 for(const dep of model.dependencies)result*=values[dep.attributeId]!**dep.weight;
 return positive(result,"property value");
}
/** D93 fixture: the prepared configuration explicitly provides its own optimum;
 * no implicit mapping between redesigned power and optimum mana. */
export function offDesignMana(power:number,optimumPower:number,optimumMana:number,efficiency:number,below:number,above:number):number{
 positive(power,"selected power");positive(optimumPower,"optimal power");positive(optimumMana,"optimal mana");positive(efficiency,"efficiency");
 if(positive(below,"below-design penalty")>.5)throw new Error("Below-design penalty outside monotone reference domain");
 positive(above,"above-design penalty");
 const x=positive(power/optimumPower,"power ratio"),lambda=x<1?below:above;
 return positive(optimumMana/efficiency*(x+lambda*(x-1)**2),"mana cost");
}
export function evaluateOperatingPoint(input:AbilityBridgeInput,selectedPower:number):OperatingPoint{
 const def=abilityDefinitionSchema.parse(input.definition),cal=abilityCalibrationSchema.parse(input.calibration),
 dev=abilityDevelopmentSchema.parse(input.development),config=preparedAbilitySchema.parse(input.configuration);
 const {catalog}=validateCatalog(input.catalog),character=validateDevelopment(input.character,catalog);
 const snapshot=validateCapabilities(input.capabilities,character,catalog);
 requireRef(cal.ability,def,"Calibration ability");requireRef(cal.catalog,catalog,"Calibration catalog");
 requireRef(dev.character,character,"Development character");requireRef(dev.ability,def,"Development ability");requireRef(dev.calibration,cal,"Development calibration");
 requireRef(config.character,character,"Configuration character");requireRef(config.ability,def,"Configuration ability");
 requireRef(config.development,dev,"Configuration development");requireRef(config.calibration,cal,"Configuration calibration");
 const normalizedIds=new Set(catalog.attributes.filter(a=>a.unit==="normalized").map(a=>a.id));
 const calculate=(values:Readonly<Record<string,number>>):OperatingProperties=>({
  speed:property(cal.speed,dev.ranks.speed,values,normalizedIds),
  maxPower:property(cal.maxPower,dev.ranks.maxPower,values,normalizedIds),
  efficiency:property(cal.efficiency,dev.ranks.efficiency,values,normalizedIds)
 });
 const permanent=calculate(snapshot.permanent),effective=calculate(snapshot.effective);
 // Restricted reference envelope. The designed optimum is validated permanently.
 // Allowing a temporary buff to exceed the permanent envelope is not settled.
 if(config.optimalPower>permanent.maxPower)throw new Error("Configuration exceeds permanent power envelope");
 positive(selectedPower,"selected power");
 if(selectedPower>Math.min(permanent.maxPower,effective.maxPower))throw new Error("Selected power exceeds reference envelope");
 return {permanent,effective,power:selectedPower,mana:offDesignMana(selectedPower,config.optimalPower,config.optimalMana,effective.efficiency,cal.belowDesignPenalty,cal.aboveDesignPenalty),
  durationTicks:tick(def.referenceDurationTicks/effective.speed),rangeMetres:def.rangeMetres,
  definitionHash:digest(def),calibrationHash:digest(cal),characterHash:digest(character),developmentHash:digest(dev),
  configurationHash:digest(config),capabilityHash:digest(snapshot),
  provenanceIds:[def.id+"@"+def.revision,cal.id+"@"+cal.revision,config.id+"@"+config.revision,dev.acquisitionAuthorizationId,dev.rankAuthorizationId,config.designAuthorizationId,config.capacityAuthorizationId]};
}
export interface ReferenceCastRequest{
 readonly actionId:string;readonly actor:string;readonly manaPool:string;readonly targetHp:string;
 readonly targetDistanceMetres:number;readonly flightTicks:number;readonly hit:"nominal-hit"|"miss";
 readonly hitAuthorizationId:string;
 readonly schedulePolicy:"D89-quarter-cost-three-quarter-release";
}
export interface ReferenceCast{
 readonly action:ActionSpec;readonly bindings:readonly CombatBinding[];readonly operatingPoint:OperatingPoint;
 readonly authorizationId:string;readonly schedulePolicy:ReferenceCastRequest["schedulePolicy"];readonly contentHash:string;
}
/** D89/D92–93 representative nominal action. Upstream hit adjudication is mandatory;
 * range alone, prepared configuration and selected power never establish a hit. */
export function prepareReferenceCast(input:AbilityBridgeInput,selectedPower:number,request:ReferenceCastRequest):ReferenceCast{
 const def=abilityDefinitionSchema.parse(input.definition),point=evaluateOperatingPoint(input,selectedPower);
 if(!request.hitAuthorizationId.trim()||request.schedulePolicy!=="D89-quarter-cost-three-quarter-release"||
  ![request.actionId,request.actor,request.manaPool,request.targetHp].every(x=>/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(x)&&!Object.hasOwn(Object.prototype,x))||
  (request.hit!=="nominal-hit"&&request.hit!=="miss"))throw new Error("Explicit reference action and hit authorization required");
 if(!Number.isFinite(request.targetDistanceMetres)||request.targetDistanceMetres<0||request.targetDistanceMetres>point.rangeMetres)
  throw new Error("Target outside reference range");
 const action:ActionSpec={id:request.actionId,actor:request.actor,duration:point.durationTicks,milestones:[
  {id:"pay",at:tick(point.durationTicks/4),kind:"cost",poolId:request.manaPool,amount:point.mana},
  {id:"release",at:tick(point.durationTicks*3/4),kind:"release",flight:tick(request.flightTicks)}
 ]};
 const bindings:CombatBinding[]=request.hit==="nominal-hit"?[{actionId:action.id,eventKind:"impact",milestoneId:"release",effect:{id:action.id+"-impact",kind:"attack",targetHp:request.targetHp,components:[{amount:point.power,origin:def.origin,mechanism:def.mechanism}]}}]:[];
 const instance={action,bindings,operatingPoint:point,authorizationId:request.hitAuthorizationId,schedulePolicy:request.schedulePolicy};
 return {...instance,contentHash:digest(instance)};
}
