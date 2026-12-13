import {describe,expect,it} from "vitest";
import {createKernel,startAction,type ActionSpec} from "../src/kernel.js";
import {createCombat,advanceCombat,mitigateComponent,type CombatState,type CombatBinding,type CombatEffect} from "../src/combat.js";
const ms=(v:number)=>v*1000;
const pool=(id:string,balance=100)=>({id,unit:id,capacity:balance,balance});
const component=(amount:number,origin="magic",mechanism="physical")=>({amount,origin,mechanism});
function until(s:CombatState,time:number,bindings:readonly CombatBinding[]):CombatState{
  const target=ms(time);for(let i=0;i<100;i++){const r=advanceCombat(s,target,bindings);if(r.kind!=="advanced")throw new Error(r.reason);s=r.state;if(s.kernel.time===target)return s;}throw new Error("Too many events");
}
const start=(s:CombatState,a:ActionSpec):CombatState=>({...s,kernel:startAction(s.kernel,a)});
const bolt:ActionSpec={id:"bolt",actor:"attacker",duration:ms(800),milestones:[{id:"pay",at:ms(600),kind:"cost",poolId:"attacker-mana",amount:8},{id:"release",at:ms(600),kind:"release",flight:ms(200)}]};
const defense:ActionSpec={id:"defense",actor:"defender",duration:ms(200),milestones:[{id:"pay",at:ms(200),kind:"cost",poolId:"defender-mana",amount:5}]};
const melee:ActionSpec={id:"melee",actor:"attacker",duration:ms(600),milestones:[{id:"pay",at:ms(600),kind:"cost",poolId:"attacker-stamina",amount:5}]};
const activation:CombatEffect={id:"barrier-deploy",kind:"activate",barrier:{id:"barrier",targetHp:"defender-hp",manaPool:"defender-mana",integrity:30,duration:ms(3000),maintenancePerSecond:1,loadPerDamage:.1}};
const impact:CombatEffect={id:"bolt-impact",kind:"attack",targetHp:"defender-hp",components:[component(25)],interception:{barrierId:"barrier",covered:true,resistanceSufficient:true}};
const bindings:CombatBinding[]=[{actionId:"bolt",eventKind:"impact",milestoneId:"release",effect:impact},{actionId:"defense",eventKind:"complete",effect:activation},{actionId:"melee",eventKind:"complete",effect:{id:"melee-hit",kind:"attack",targetHp:"defender-hp",components:[component(20,"martial")]}}];
function fixture(mana=100){return createCombat(createKernel([pool("attacker-mana"),pool("defender-mana",mana),pool("attacker-stamina"),pool("defender-hp")]));}
describe("D91 and D95 reference combat",()=>{
  it("applies mitigation in physical order and matches separate damage tags",()=>{
    const flat={kind:"flat",value:20} as const,proportional={kind:"proportional",value:.4} as const,absorption={kind:"absorption",value:30} as const;
    expect(mitigateComponent(component(100),[absorption,proportional,flat])).toEqual({remaining:22,absorbed:30});
    expect(mitigateComponent(component(100),[proportional,flat,absorption])).toEqual({remaining:10,absorbed:30});
    expect(mitigateComponent(component(40,"magic","physical"),[{kind:"flat",value:10,mechanism:"thermal"}]).remaining).toBe(40);
  });
  it("reproduces the D95 timeline including same-time activation, maintenance and melee",()=>{
    for(const order of [bindings,[...bindings].reverse()]){
      let s=until(start(fixture(),bolt),600,order);s=start(s,defense);s=until(s,800,order);
      expect(s.kernel.pools["attacker-mana"]?.balance).toBe(92);
      expect(s.barriers.barrier?.remainingIntegrity).toBe(5);
      expect(s.kernel.pools["defender-hp"]?.balance).toBe(100);
      s=until(s,3800,order);expect(s.kernel.pools["defender-mana"]?.balance).toBeCloseTo(89.5,10);expect(s.barriers.barrier?.active).toBe(false);
      s=until(s,3900,order);s=start(s,melee);s=until(s,4500,order);
      expect(s.kernel.pools["defender-hp"]?.balance).toBe(80);expect(s.kernel.pools["attacker-stamina"]?.balance).toBe(95);
    }
  });
  it("rolls back the whole batch when deployment plus load is unaffordable",()=>{
    let s=until(start(fixture(7),bolt),600,bindings);s=start(s,defense);
    const r=advanceCombat(s,ms(800),bindings);expect(r.kind).toBe("stopped");
    expect(r.state.kernel.pools["defender-mana"]?.balance).toBe(7);expect(r.state.barriers.barrier).toBeUndefined();
    expect(r.state.kernel.time).toBe(ms(600));
  });
  it("commits mutual defeat without attack insertion precedence",()=>{
    const a=(id:string):ActionSpec=>({id,actor:id,duration:ms(100),milestones:[]});
    const effects:CombatBinding[]=[{actionId:"a",eventKind:"complete",effect:{id:"a-hit",kind:"attack",targetHp:"b-hp",components:[component(10)]}},{actionId:"b",eventKind:"complete",effect:{id:"b-hit",kind:"attack",targetHp:"a-hp",components:[component(10)]}}];
    for(const order of [["a","b"],["b","a"]]){
      const s=order.reduce((v,id)=>start(v,a(id)),createCombat(createKernel([pool("a-hp",10),pool("b-hp",10)])));
      const r=until(s,100,effects);expect(r.kernel.pools["a-hp"]?.balance).toBe(0);expect(r.kernel.pools["b-hp"]?.balance).toBe(0);
    }
  });
  it("stops shared absorption conflicts rather than selecting an attack by queue order",()=>{
    let s=until(start(fixture(),bolt),600,bindings);s=start(s,defense);
    const second:CombatBinding={actionId:"bolt",eventKind:"impact",milestoneId:"release",effect:{...impact,id:"second"} as CombatEffect};
    for(const b of [[...bindings,second],[second,...bindings]]){
      const r=advanceCombat(s,ms(800),b);expect(r.kind).toBe("stopped");expect(r.state.barriers.barrier).toBeUndefined();expect(r.state.kernel.pools["defender-hp"]?.balance).toBe(100);
    }
  });
});
