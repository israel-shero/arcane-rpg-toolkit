import { describe, expect, it } from "vitest";
import { advanceResource, debitResource, recoverResource, type ResourcePool } from "../src/resources.js";
const pool: ResourcePool = { id:"stamina",unit:"stamina",capacity:100,balance:100 };
describe("D88 fixed-rate resource reference", () => {
  it("reproduces nine 20-point debits from 0 to 80 seconds and final recovery", () => {
    let current=pool;
    let spent=0;
    for(let i=0;i<9;i++){
      const debit=debitResource(current,20);
      expect(debit.kind).toBe("paid");
      if(debit.kind!=="paid") throw new Error("fixture debit failed");
      spent+=debit.spent;
      current=debit.pool;
      if(i===8) expect(current.balance).toBe(0);
      const result=advanceResource(current,{recoveryPerSecond:1,expenditurePerSecond:0},10);
      expect(result.kind).toBe("advanced");
      current=result.pool;
    }
    expect(spent).toBe(180);
    expect(current.balance).toBe(10);
    expect(pool.balance).toBe(100);
  });
  it("stops at first depletion, including exact boundary and starting zero", () => {
    const initial={...pool,balance:10};
    const rates={recoveryPerSecond:1,expenditurePerSecond:3};
    for(const dt of [5,8]) expect(advanceResource(initial,rates,dt)).toMatchObject({kind:"depleted",elapsedSeconds:5,pool:{balance:0},spent:15,recovered:5});
    expect(advanceResource({...pool,balance:0},rates,10)).toMatchObject({kind:"depleted",elapsedSeconds:0});
    expect(advanceResource({...pool,balance:0},{recoveryPerSecond:1,expenditurePerSecond:1},10).kind).toBe("unresolved");
  });
  it("caps recovery and records waste without mutating inputs", () => {
    expect(advanceResource({...pool,balance:95},{recoveryPerSecond:2,expenditurePerSecond:1},10)).toMatchObject({kind:"advanced",pool:{balance:100},spent:10,recovered:15,wastedRecovery:5});
    expect(recoverResource({...pool,balance:95},10)).toMatchObject({pool:{balance:100},recovered:5,wastedRecovery:5});
    expect(debitResource({...pool,balance:7},8)).toMatchObject({kind:"unaffordable",pool:{balance:7},deficit:1});
  });
  it("preserves partition invariance on fixed non-depleting segments", () => {
    for(let k=1;k<=20;k++){
      const initial={...pool,balance:10+k};
      const rates={recoveryPerSecond:k/10,expenditurePerSecond:.3};
      const whole=advanceResource(initial,rates,20);
      const first=advanceResource(initial,rates,7);
      const second=advanceResource(first.pool,rates,13);
      expect(whole.kind).toBe("advanced");
      expect(second.pool.balance).toBeCloseTo(whole.pool.balance,10);
    }
  });
  it("rejects invalid domains and does not assume a capacity-shrink rule", () => {
    expect(()=>debitResource({...pool,capacity:50},1)).toThrow(/capacity/);
    expect(()=>advanceResource(pool,{recoveryPerSecond:-1,expenditurePerSecond:0},1)).toThrow();
    expect(()=>recoverResource(pool,Infinity)).toThrow();
  });
});
