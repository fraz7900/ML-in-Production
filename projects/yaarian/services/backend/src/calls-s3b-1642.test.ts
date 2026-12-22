// T-029 S3b (F-T-029-1642, Astra PR #158 round 1): an overlapping end that plain-read `accepted` must not hold P (shared) while it
// waits on the call row that end 1's cleanRoom still holds, because that stalls a V-F block (design section 3, H-111).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Services } from "./services.js";
import { PairLockScenario, idleMedia, type Role, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { lockPairKeys, transact } from "./db.js";

function signal() {
  let fire!: () => void;
  const promise = new Promise<void>((resolve) => { fire = resolve; });
  return { fire, promise };
}
let suite: Suite;
async function run(test: (ctx: {
  config: Services["config"]; nonce: string; resume: ReturnType<typeof signal>; s: PairLockScenario; id: string; call: string; closed: ReturnType<typeof signal>;
  end: (role: Role) => ReturnType<PairLockScenario["send"]>;
  a: import("./pair-lock-harness.js").User; b: import("./pair-lock-harness.js").User;
  release: ReturnType<typeof signal>;
}) => Promise<void>) {
  const closed = signal(), resume = signal(), release = signal();
  let nonce = "";
  const s = new PairLockScenario(suite, {}, { ...idleMedia,
    occupied: async () => true,
    open: async (_, n) => { nonce = n; return "sid"; },
    probe: async () => ({ nonce, sid: "sid" }),
    close: async () => { closed.fire(); await resume.promise; },
  });
  try {
    const [a,b] = await s.users(2);
    const id = await s.callEnabled(a!,b!);
    const setup = s.role("setup");
    const created = await s.send(setup,"POST","/v1/calls",a,{friendshipId:id});
    expect(created.statusCode).toBe(201);
    const call = created.json<{id:string}>().id;
    const action = (role: Role, action: string) => s.send(role,"POST",`/v1/calls/${call}/actions`,b,{callId:call,action});
    expect((await action(setup,"accept")).statusCode).toBe(200);
    await test({s,id,config:suite.config,nonce,resume,call,closed,end:r=>action(r,"end"),a:a!,b:b!,release});
  } finally {
    release.fire(); resume.fire();
    await s.finish();
  }
}
// F-T-029-1803: guarded like the sibling files, and the isolated database is created in beforeAll with its own setup budget.
describe.skipIf(skipDbTests)("F-T-029-1642 (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
afterAll(async () => { await suite?.close(); }, 15_000);
it("1642 a concurrent end that read accepted must not pin P while waiting on committed cleanup", async () => {
  await run(async ({s,a,b,call,end,closed,release}) => {
    const holder=s.role("holder"), first=s.role("first"), second=s.role("second"), barrier=s.role("barrier"), block=s.role("block");
    const gate=await s.hold(holder,["LOCK TABLE room_cleanup IN SHARE MODE"]);
    await s.park(first,()=>end(first),holder);
    // Queue an exclusive waiter so the second end reads the live row, but only gets P after close starts.
    await s.park(barrier,()=>transact(barrier.pool,async db=>{
      await lockPairKeys(db,[a.accountId,b.accountId],"exclusive");
      await release.promise;
    }),first);
    const repeat=await s.park(second,()=>end(second),barrier);
    await gate.release();
    await closed.promise;
    release.fire();
    await s.waitBlocked(second,first,repeat);
    const result=await s.observe(block,second,()=>s.send(block,"POST","/v1/blocks",a,{accountId:b.accountId}));
    const state=await holder.pool.query("SELECT state FROM calls WHERE id=$1",[call]);
    expect(state.rows).toEqual([{state:"ended"}]);
    expect(await s.blockedBackends(second,first)).toHaveLength(1);
    expect(result.kind).toBe("completed");
    if(result.kind==="completed") expect((await result.response).statusCode).toBe(204);
  });
},20000);
});
