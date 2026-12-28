// Place beside pair-lock-harness.ts. Run vitest run src/pr159-astra.test.ts
import { randomUUID } from "node:crypto";
import { afterAll, afterEach, beforeAll, beforeEach, describe, it, expect } from "vitest";
import { PairLockScenario, idleMedia, type Suite, type User, type Role } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

function signal() {
  let fire!: () => void;
  const promise = new Promise<void>(resolve => { fire = resolve; });
  return { fire, promise };
}
describe.skipIf(skipDbTests)("PR #159 Astra repros", () => {
  let suite: Suite, s: PairLockScenario, a: User, b: User, id: string, setup: Role;
  let room: {sid: string; nonce: string} | null, occupied: boolean;
  let entered: ReturnType<typeof signal>, release: ReturnType<typeof signal>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 90000);
  afterAll(async () => { await suite?.close(); }, 30000);
  beforeEach(async () => {
    entered = signal(); release = signal(); room = null; occupied = false;
    s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true, CALL_RING_TIMEOUT_SECONDS: 60 }, {
      ...idleMedia,
      open: async (_, nonce) => { room = { sid: "RM_" + nonce, nonce }; return room.sid; },
      probe: async () => room,
      occupied: async () => {
        const result = occupied;
        entered.fire();
        await release.promise;
        return result;
      },
    });
    const users = await s.users(2);
    a = users[0]!; b = users[1]!;
    setup = s.role("setup");
    id = await s.callEnabled(a,b);
  }, 20000);
  afterEach(async () => { release.fire(); await s.finish(); }, 20000);
  const post = (role: Role) => s.send(role,"POST","/v1/calls",a,{friendshipId:id});
  const act = (role: Role, callId: string, action: string) => s.send(role,"POST",
    `/v1/calls/${callId}/actions`,action === "cancel" ? a : b,{callId,action});
  async function create(accept: boolean) {
    const made = await post(setup);
    expect(made.statusCode).toBe(201);
    const call = made.json<{id:string}>().id;
    if (accept) expect((await act(setup,call,"accept")).statusCode).toBe(200);
    return call;
  }
  const off = (role: Role, user: User) => s.send(role,"PUT",`/v3/friendships/${id}/call-consent`,user,
    {friendshipId:id,enabled:false,writer:randomUUID(),op:randomUUID(),writeSeq:1,base:0,era:1});

  it("1781 V already OFF must not queue behind F's v3 OFF at C", async () => {
    const call = await create(false);
    expect((await off(setup,a)).statusCode).toBe(200);
    const friend=s.role("friend"), holder=s.role("holder"), viewer=s.role("viewer");
    const gate=await s.hold(holder,[["SELECT id FROM calls WHERE id=$1 FOR UPDATE",[call]]]);
    const revoking=await s.park(friend,()=>off(friend,b),holder);
    const verdict=await s.observe(viewer,friend,()=>post(viewer));
    await gate.release();
    expect((await revoking.promise).statusCode).toBe(200);
    expect(verdict.kind).toBe("completed");
    if(verdict.kind==="completed") expect((await verdict.response).json()).toMatchObject({error:"no_mutual_consent"});
  }, 15000);

  it("1782 the probed call ended during occupied, so refuse the stale replacement", async () => {
    const call=await create(true);
    const pending=s.start(()=>post(s.role("poster")));
    await entered.promise;
    expect((await act(setup,call,"end")).statusCode).toBe(200);
    release.fire();
    const result=await pending.promise;
    expect([result.statusCode,result.json().error]).toEqual([409,"conflict"]);
  },15000);

  it("1783 receive disabled before the previous ringing call releases the pair", async () => {
    const call=await create(false);
    const holder=s.role("holder"), poster=s.role("poster");
    await suite.pool.query("UPDATE calls SET ring_expires_at=clock_timestamp()+interval '2 seconds' WHERE id=$1",[call]);
    const gate=await s.hold(holder,[["SELECT id FROM calls WHERE id=$1 FOR UPDATE",[call]]]);
    const pending=await s.park(poster,()=>post(poster),holder);
    expect((await s.send(setup,"PUT","/v1/me/call-settings",b,{receiveCalls:false,quietHours:null})).statusCode).toBe(200);
    const live=async () => (await suite.pool.query("SELECT ring_expires_at>clock_timestamp() AS live FROM calls WHERE id=$1",[call])).rows[0].live;
    expect(await live()).toBe(true);
    await s.until("prior ring expires",async()=>!(await live()),5000);
    await gate.release();
    const result=await pending.promise;
    expect(result.statusCode).toBe(409);
  },15000);

  it("1784 an empty result for the evicted room must not end its occupied repair", async () => {
    const call=await create(true);
    const original=room!.sid;
    room=null;
    const pending=s.start(()=>post(s.role("poster")));
    await entered.promise;
    expect((await s.send(setup,"POST",`/v1/calls/${call}/token`,b)).statusCode).toBe(200);
    expect((room as {sid:string}|null)?.sid).toBeTruthy();
    expect((room as {sid:string}|null)?.sid).not.toBe(original);
    occupied=true;
    release.fire();
    const result=await pending.promise;
    const saved=await suite.pool.query("SELECT state FROM calls WHERE id=$1",[call]);
    expect([result.statusCode,saved.rows[0].state]).toEqual([409,"accepted"]);
  },15000);
});
