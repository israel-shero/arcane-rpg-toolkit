/** D70–86 reference observer models. Inputs are observer-accessible evidence, never hidden truth. */
import {normalSample,type RandomContext} from "./replay.js";
function finite(v:number):number{if(!Number.isFinite(v))throw new RangeError("Nonfinite observer quantity");return v;}
function nn(v:number):number{if(finite(v)<0)throw new RangeError("Negative observer quantity");return v;}
function pos(v:number):number{if(finite(v)<=0)throw new RangeError("Positive observer quantity required");return v;}
function prob(v:number):number{if(nn(v)>1)throw new RangeError("Invalid probability");return v;}
/** Stable log normal survival; asymptotic expansion for positive far tails. */
export function logNormalSurvival(z:number):number{
 if(z===Infinity)return -Infinity;if(z===-Infinity)return 0;finite(z);
 if(z>=8){const x=1/(z*z);return -.5*z*z-Math.log(z)-.5*Math.log(2*Math.PI)+Math.log(1-x+3*x*x-15*x**3+105*x**4-945*x**5);}
 if(z<0)return Math.log1p(-Math.exp(logNormalSurvival(-z)));
 if(z===0)return Math.log(.5);
 const a=z/Math.SQRT2,t=1/(1+.5*a);
 const p=-1.26551223+t*(1.00002368+t*(.37409196+t*(.09678418+t*(-.18628806+t*(.27886807+t*(-1.13520398+t*(1.48851587+t*(-.82215223+t*.17087277))))))));
 return Math.log(.5*t)-a*a+p;
}
export interface CueEpisode {readonly context:RandomContext;readonly sensitivity:number;readonly latencyMs:number;readonly sigma:number}
export interface CueRamp {readonly slopePerMs:number;readonly maxStrength:number}
export function awarenessTime(seed:string,episode:CueEpisode,ramp:CueRamp):number|undefined{
 const logThreshold=nn(episode.sigma)*normalSample(seed,episode.context).value-Math.log(pos(episode.sensitivity));
 const max=nn(ramp.maxStrength),slope=pos(ramp.slopePerMs),latency=nn(episode.latencyMs);
 if(max===0||logThreshold>Math.log(max))return undefined;
 const crossing=Math.exp(logThreshold)/slope;
 return finite(crossing+latency);
}
export interface CueEvidence {readonly id:string;readonly diagnosticity:number;readonly perceivedInconsistency:number}
export function evidenceScore(cues:readonly CueEvidence[]):number|undefined{
 if(!cues.length)return undefined;
 const seen=new Set<string>();let score=0;
 for(const cue of cues){if(!cue.id||seen.has(cue.id))throw new Error("Repeated cue identity; correlation policy unresolved");seen.add(cue.id);score+=finite(cue.diagnosticity)/(1+nn(cue.perceivedInconsistency));}
 return finite(score);
}
export function recognitionPublication(evidenceTimeMs:number,awarenessMs:number,detectionLatencyMs:number,recognitionLatencyMs:number,overlap:number):number{
 nn(evidenceTimeMs);nn(awarenessMs);nn(detectionLatencyMs);nn(recognitionLatencyMs);prob(overlap);
 return Math.max(awarenessMs,Math.max(evidenceTimeMs,awarenessMs-overlap*Math.min(detectionLatencyMs,recognitionLatencyMs))+recognitionLatencyMs);
}
export interface Hypothesis {readonly id:string;readonly prior:number;readonly support:number;readonly offset:number}
export interface Weight {readonly id:string;readonly probability:number}
function normalizedLogWeights(items:readonly {id:string;logWeight:number}[]):Weight[]{
 if(!items.length||new Set(items.map(x=>x.id)).size!==items.length||items.some(x=>!x.id))throw new Error("Invalid disjoint hypothesis IDs");
 const max=Math.max(...items.map(x=>x.logWeight));if(!Number.isFinite(max))throw new Error("No supported hypothesis mass");
 const weights=items.map(x=>Math.exp(x.logWeight-max)),sum=weights.reduce((a,b)=>a+b,0);
 return items.map((x,i)=>({id:x.id,probability:weights[i]!/sum}));
}
function checkMass(weights:readonly Weight[]):void{
 if(!weights.length||new Set(weights.map(x=>x.id)).size!==weights.length||weights.some(x=>!x.id))throw new Error("Invalid hypothesis partition");
 if(Math.abs(weights.reduce((a,b)=>a+prob(b.probability),0)-1)>1e-10)throw new Error("Hypothesis mass must sum to one");
}
export function recognitionWeights(hypotheses:readonly Hypothesis[],competence:number,temperature:number):Weight[]{
 nn(competence);pos(temperature);checkMass(hypotheses.map(h=>({id:h.id,probability:h.prior})));
 return normalizedLogWeights(hypotheses.map(h=>({id:h.id,logWeight:Math.log(pos(h.prior))+(competence*finite(h.support)+finite(h.offset))/temperature})));
}
export function persistentOffset(seed:string,context:RandomContext):number{return normalSample(seed,context).value/Math.SQRT2;}
export function refineWeight(parent:Weight,children:readonly Weight[]):Weight[]{
 prob(parent.probability);checkMass(children);return children.map(x=>({id:x.id,probability:parent.probability*x.probability}));
}
export interface TimingHypothesis extends Weight {readonly medianMs:number;readonly sigma:number}
function survival(h:TimingHypothesis,t:number):number{
 pos(h.medianMs);pos(h.sigma);nn(t);return t===0?0:logNormalSurvival((Math.log(t)-Math.log(h.medianMs))/h.sigma);
}
function logSum(values:readonly number[]):number{const max=Math.max(...values);if(max===-Infinity)return max;return max+Math.log(values.reduce((s,v)=>s+Math.exp(v-max),0));}
export function timingUncertainty(situational:number,scale:number,competence:number):number{return Math.hypot(nn(situational),nn(scale)/pos(competence));}
export function combineIndependentMedians(estimates:readonly {id:string;medianMs:number;sigma:number}[]):number{
 if(!estimates.length||new Set(estimates.map(x=>x.id)).size!==estimates.length)throw new Error("Distinct independent estimates required");
 let weighted=0,total=0;for(const e of estimates){const w=1/pos(e.sigma)**2;weighted+=w*Math.log(pos(e.medianMs));total+=w;}return pos(Math.exp(weighted/total));
}
/** Original time origin retained; elapsed is absolute observable non-resolution, never incrementally reapplied. */
export function conditionTiming(hypotheses:readonly TimingHypothesis[],elapsedMs:number):Weight[]{
 checkMass(hypotheses);nn(elapsedMs);
 return normalizedLogWeights(hypotheses.map(h=>({id:h.id,logWeight:Math.log(h.probability)+survival(h,elapsedMs)})));
}
export function remainingCdf(hypotheses:readonly TimingHypothesis[],elapsedMs:number,remainingMs:number):number{
 checkMass(hypotheses);nn(elapsedMs);nn(remainingMs);
 const logMix=(t:number)=>logSum(hypotheses.map(h=>Math.log(h.probability)+survival(h,t)));
 const base=logMix(elapsedMs);if(!Number.isFinite(base))throw new Error("Unsupported survival domain or impossible evidence");
 return Math.max(0,Math.min(1,-Math.expm1(logMix(finite(elapsedMs+remainingMs))-base)));
}
export function remainingQuantile(hypotheses:readonly TimingHypothesis[],elapsedMs:number,q:number):number{
 if(prob(q)<=0||q>=1)throw new RangeError("Interior quantile required");
 let hi=1;while(remainingCdf(hypotheses,elapsedMs,hi)<q){hi*=2;if(!Number.isFinite(hi))throw new Error("Quantile outside numeric domain");}
 let lo=0;for(let i=0;i<80;i++){const mid=(lo+hi)/2;if(remainingCdf(hypotheses,elapsedMs,mid)<q)lo=mid;else hi=mid;}return hi;
}
export interface ReactionWindow {readonly id:string;readonly opens: number;readonly closes:number}
/** Static compatible known windows only. Dynamic evidence and feasibility are external inputs. */
export function consolidateWindows(windows:readonly ReactionWindow[]):readonly {time:number;ids:readonly string[]}[]{
 if(new Set(windows.map(w=>w.id)).size!==windows.length)throw new Error("Duplicate window");
 for(const w of windows)if(!w.id||nn(w.opens)>nn(w.closes))throw new Error("Invalid reaction window");
 let remaining=[...windows].sort((a,b)=>a.closes-b.closes||a.id.localeCompare(b.id));
 const result:{time:number;ids:string[]}[]=[];
 while(remaining.length){const time=remaining[0]!.closes,group=remaining.filter(w=>w.opens<=time&&w.closes>=time);result.push({time,ids:group.map(w=>w.id).sort()});const ids=new Set(group.map(w=>w.id));remaining=remaining.filter(w=>!ids.has(w.id));}
 return result;
}
export interface ConsequenceHypothesis extends TimingHypothesis {readonly consequence:number;readonly preventionProbability:number}
export function responseRisk(hypotheses:readonly ConsequenceHypothesis[],delayMs:number,durationMs:number,cost:number,severity:number):{loss:number;severeRisk:number}{
 checkMass(hypotheses);nn(delayMs);nn(durationMs);nn(cost);nn(severity);
 let loss=cost,severeRisk=0;
 for(const h of hypotheses){const failure=1-prob(h.preventionProbability)*Math.exp(survival(h,finite(delayMs+durationMs)));const c=nn(h.consequence);loss+=h.probability*c*failure;if(c>=severity)severeRisk+=h.probability*failure;}
 return {loss,severeRisk};
}
/** Monotone binary complete-prevention fixture; mechanical feasibility is a separate constraint. */
export function riskDeadline(hypotheses:readonly ConsequenceHypothesis[],durationMs:number,severity:number,tolerance:number,maxDelayMs:number):number|undefined{
 prob(tolerance);nn(maxDelayMs);const risk=(d:number)=>responseRisk(hypotheses,d,durationMs,0,severity).severeRisk;
 if(risk(0)>tolerance)return undefined;if(risk(maxDelayMs)<=tolerance)return maxDelayMs;
 let lo=0,hi=maxDelayMs;for(let i=0;i<70;i++){const mid=(lo+hi)/2;if(risk(mid)<=tolerance)lo=mid;else hi=mid;}return lo;
}
