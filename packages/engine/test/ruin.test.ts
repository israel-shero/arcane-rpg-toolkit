import {describe,expect,it} from "vitest";
import {RuinSession,replayRuin,type Approach} from "../src/ruin.js";
import {digest} from "../src/replay.js";
describe("D99 nominal playable ruin",()=>{
 it("executes four routes against the same objective, timing and world",()=>{
  const expected=[["fight","collapsed",60,0,100,100],["distract","rescued",35,100,100,97],["passage","rescued",45,100,100,99],["stabilize","rescued",100,100,95,95]] as const;
  for(const [route,outcome,time,xp,mana,stamina] of expected){
   const game=new RuinSession(),first=game.view();
   expect(first.options).toHaveLength(4);expect(first.resources.map(p=>p.id)).toEqual(["health","mana","stamina"]);
   expect(JSON.stringify(first)).not.toContain("guardian-hp");
   let v=game.choose(route);if(v.outcome==="in-progress")v=game.choose("continue");
   expect(v.outcome).toBe(outcome);expect(v.timeSeconds).toBe(time);expect(v.awardXp).toBe(xp);
   expect(v.resources.find(p=>p.id==="mana")?.balance).toBe(mana);expect(v.resources.find(p=>p.id==="stamina")?.balance).toBe(stamina);
   const record=game.exportRecord();expect(record.ledger.balances.companion).toBe(xp);
   expect(digest(replayRuin(JSON.parse(JSON.stringify(record)) as typeof record))).toBe(digest(record));
  }
 });
 it("allows withdrawal after preparation, preserving time and paid costs",()=>{
  for(const route of ["distract","passage","stabilize"] as Approach[]){
   const game=new RuinSession();const prepared=game.choose(route);expect(prepared.options.map(o=>o.id)).toEqual(["continue","withdraw"]);
   const v=game.choose("withdraw");expect(v.outcome).toBe("withdrawn");expect(v.timeSeconds).toBe(prepared.timeSeconds);expect(v.resources).toEqual(prepared.resources);expect(v.awardXp).toBe(0);
   expect(()=>game.choose("continue")).toThrow(/ended/);
  }
 });
 it("detects modified objective records during replay",()=>{
  const game=new RuinSession();game.choose("passage");game.choose("continue");
  const r=game.exportRecord();const bad={...r,ledger:{...r.ledger,balances:{leader:999,companion:100}}};
  expect(()=>replayRuin(bad)).toThrow(/divergence/);
 });
});
