// Copy to services/backend/src and run vitest run src/pr158-astra.test.ts
import { it, expect } from "vitest";
import { PairLockScenario, idleMedia, type Role } from "./pair-lock-harness.js";
import { isolatedDatabase } from "./test-db.js";
import { lockPairKeys, transact } from "./db.js";

function signal() {
  let fire!: () => void;
  const promise = new Promise<void>((resolve) => { fire = resolve; });
  return { fire, promise };
}
async function run(test: (ctx: {
  s: PairLockScenario; id: string; call: string; closed: ReturnType<typeof signal>;
  end: (role: Role) => ReturnType<PairLockScenario["send"]>;
  a: import("./pair-lock-harness.js").User; b: import("./pair-lock-harness.js").User;
  release: ReturnType<typeof signal>;
}) => Promise<void>) {
  const suite = await isolatedDatabase();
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
    const call = (await s.send(setup,"POST","/v1/calls",a,{friendshipId:id})).json().id;
    const action = (role: Role, action: string) => s.send(role,"POST",`/v1/calls/${call}/actions`,b,{callId:call,action});
    expect((await action(setup,"accept")).statusCode).toBe(200);
    await test({s,id,call,closed,end:r=>action(r,"end"),a:a!,b:b!,release});
  } finally {
    release.fire(); resume.fire();
    await s.finish();
    await suite.close();
  }
}
it("1641 first mint and new call for occupied pair must serialize without deadlock", async () => {
  await run(async ({s,id,call,a}) => {
    const holder=s.role("holder"), mint=s.role("mint"), create=s.role("create");
    // Pause the first mint at the participant INSERT, after the call lock.
    const gate=await s.hold(holder,["LOCK TABLE call_participants IN SHARE MODE"]);
    const token=await s.park(mint,()=>s.send(mint,"POST",`/v1/calls/${call}/token`,a),holder);
    const retry=await s.park(create,()=>s.send(create,"POST","/v1/calls",a,{friendshipId:id}),mint);
    console.log("before release",await s.activity());
    await gate.release();
    await new Promise(resolve=>setTimeout(resolve,100));
    console.log("after release",await s.activity());
    expect([(await token.promise).statusCode,(await retry.promise).statusCode]).toEqual([200,409]);
  });
},20000);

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
    console.log("during close",call,await s.activity());
    expect(result.kind).toBe("completed");
    if(result.kind==="completed") expect((await result.response).statusCode).toBe(204);
  });
},20000);
