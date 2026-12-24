import {RoomServiceClient} from 'livekit-server-sdk';
// T-041 S5c2 (design t041-s5-design.md section 5 and test 9): a block beside whoever holds the row of the running call.
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { mustEndPasses } from "../../projects/yaarian/services/backend/src/calls/must-end.js";
import { expireRingingCalls } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { insertJoin, type World } from "../../projects/yaarian/services/backend/src/join-fixtures.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { processInboxEvent } from "../../projects/yaarian/services/backend/src/rooms/join-check.js";
import { HeldTooLong, liveKitMedia, retryRoomCleanup } from "../../projects/yaarian/services/backend/src/rooms/media.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { callPeople, type TestCall } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../projects/yaarian/services/backend/src/test-db.js";

const ENDS = ["call.ended", "call.cancelled", "call.declined", "call.expired"];

describe.skipIf(skipDbTests)("T-041 S5c2 a block and a held call row (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  const events = vi.spyOn(Delivery.prototype, "event");
  const pushes = [vi.spyOn(Delivery.prototype, "standard"), vi.spyOn(Delivery.prototype, "voip")];
  const servers: Server[] = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
    app = buildApp({ config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
    // The seeded practice calls are healthy: only what a test does may end one.
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    services = { pool: suite.pool, config, delivery: new Delivery(undefined), media: idleMedia, warnRoomCleanup: () => undefined } as unknown as Services;
  }, 20_000);
  afterAll(async () => {
    for (const spy of [events, ...pushes]) spy.mockRestore();
    for (const server of servers) { server.closeAllConnections(); server.close(); }
    await app?.close();
    await suite?.close();
  }, 20_000);

  const state = async (call: TestCall) => (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [call.id])).rows[0]!.state;
  // Who was told that this call is over, once for each time.
  const ended = (call: TestCall) => events.mock.calls.filter(([, body]) => "callId" in body && body.callId === call.id && ENDS.includes(body.type))
    .flatMap(([accounts]) => accounts).sort();
  const both = (call: TestCall) => [call.caller.accountId, call.callee.accountId].sort();
  const waiting = async (holder: number) => (await suite.pool.query<{ pid: number }>(
    "SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [holder])).rows[0]?.pid;
  const own = async (db: { query: (sql: string) => Promise<{ rows: unknown[] }> }) =>
    ((await db.query("SELECT pg_backend_pid() AS pid")).rows[0] as { pid: number }).pid;
  // A request, and whether it has been answered.
  const watched = <T>(request: PromiseLike<T>) => {
    const seen = { answered: false };
    return { seen, reply: Promise.resolve(request).finally(() => { seen.answered = true; }) };
  };

  // The ring is delivered after the reply, and locks the call row on the way to its push. Only after that does nothing of
  // the call's making hold the row, which the ring sweep would then skip.
  const rung = (call: TestCall) => expect.poll(() => pushes[1]!.mock.calls.some(([account]) => account === call.callee.accountId),
    { timeout: 20_000 }).toBe(true);

  const pass = () => mustEndPasses(services, new AbortController().signal)();
  const row = async (sql: string, id: string) => (await suite.pool.query(sql, [id])).rows[0] as unknown;
  // Every event to one of the two since `from`, as [what, who].
  const sent = (call: TestCall, from: number) => events.mock.calls.slice(from).flatMap(([accounts, body]) =>
    accounts.filter((id) => both(call).includes(id)).map((id) => [body.type, id]));

  // A LiveKit with one room, which answers after `ms` and notes what it was asked. `gone`: DeleteRoom answers not_found.
  const liveKit = async (name: string, sid: string, ms: number, gone = false) => {
    const asked: string[] = [];
    let there = true;
    const server = createServer((request, response) => {
      const method = request.url!.split("/").pop()!;
      asked.push(method);
      request.resume();
      setTimeout(() => {
        if (method === "DeleteRoom") there = false;
        response.statusCode = gone && method === "DeleteRoom" ? 404 : 200;
        response.end(JSON.stringify(response.statusCode === 404 ? { code: "not_found" }
          : method === "ListRooms" ? { rooms: there ? [{ name, sid, metadata: "n" }] : [] } : {}));
      }, ms);
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    servers.push(server);
    const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;
    return { asked, media: liveKitMedia({ ...suite.config, LIVEKIT_URL: url }) };
  };
  // A practice call with its room and its two participants.
  const seeded = async (options: Parameters<typeof people.practiceCall>[0] = {}) => {
    const [sid, nonce] = [`RM_${randomUUID()}`, newOpaqueId("room")];
    const call = await people.practiceCall({ ...options, roomSid: sid, roomNonce: nonce });
    // A practice join wants both emails confirmed.
    await suite.pool.query("UPDATE accounts SET email_confirmed_at = clock_timestamp() WHERE id = ANY($1)",
      [[call.caller.accountId, call.callee.accountId]]);
    const identity = { caller: newOpaqueId("cp"), callee: newOpaqueId("cp") };
    await suite.pool.query("INSERT INTO call_participants VALUES ($1,$2,$3),($1,$4,$5)",
      [call.id, call.caller.accountId, identity.caller, call.callee.accountId, identity.callee]);
    return { ...call, sid, nonce, identity };
  };
  // The call's room is now the one and only clean-up that is due: a repair of `staleSid`, or a whole close.
  const due = async (call: { id: string }, staleSid: string | null) => {
    await suite.pool.query("DELETE FROM room_cleanup");
    await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1, $2)", [call.id, staleSid]);
  };
  const clean = (media: Services["media"], more: Partial<Services> = {}) => retryRoomCleanup({ ...services, media, ...more });
  const record = (id: string) => row(`SELECT attempts, retry_at > clock_timestamp() + interval '3 seconds'
    AND retry_at <= clock_timestamp() + interval '5 seconds' AS paused FROM room_cleanup WHERE call_id = $1`, id);
  // The clock of the 4 s jumps at every look, so a live call's pass has no time left at its first request.
  const late = async (work: () => Promise<unknown>) => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => (now += 5_000));
    try { await work(); } finally { clock.mockRestore(); }
  };


  for (const stage of ["db reply","signing","normal"]) it("4s since held including "+stage,async()=>{
    const c=await seeded();
    await due(c,"RM_stale");
    const lk=await liveKit(c.id,"RM_stale",1200);
    const times=[];
    let acquired=0, held=false;
    const pool={query:suite.pool.query.bind(suite.pool),connect:async()=>{
      const client=await suite.pool.connect();
      return {release:()=>client.release(),query:async(sql,args)=>{
        const reply=await client.query(sql,args);
        if(sql.includes("FOR NO KEY UPDATE")){
          acquired=performance.now();
          if(stage==="db reply"){
            const check=await suite.pool.query("SELECT id FROM calls WHERE id=$1 FOR UPDATE SKIP LOCKED",[c.id]);
            held=check.rowCount===0;
            await new Promise(r=>setTimeout(r,600))
          }
        }
        return reply
      }}
    }}
    const real=globalThis.fetch;
    const fetch=vi.spyOn(globalThis,"fetch").mockImplementation(async(url,options)=>{
      times.push([String(url).split("/").pop(),Math.floor(performance.now()-acquired)]);
      return real(url,options)
    })
    const auth=RoomServiceClient.prototype.authHeader;
    const spy=vi.spyOn(RoomServiceClient.prototype,"authHeader").mockImplementation(async function(...args){
      if(stage==="signing" && times.length===4) await new Promise(r=>setTimeout(r,600));
      return auth.apply(this,args)
    })
    try{await clean(lk.media,{pool})}finally{spy.mockRestore();fetch.mockRestore()}
    console.log(stage,times,lk.asked,await record(c.id))
    if(stage==="db reply")expect(held).toBe(true);
    expect(await record(c.id)).toEqual({attempts:0,paused:true});
    expect(times.filter(([,ms])=>ms>=4000)).toEqual([])
  })
  it("retry after cut short, absence settles, generation cleared",async()=>{
    const c=await seeded();
    await due(c,"RM_stale");
    const lk=await liveKit(c.id,"RM_stale",1100);
    await clean(lk.media);
    expect(lk.asked.at(-1)).toBe("DeleteRoom")
    expect(await record(c.id)).toEqual({attempts:0,paused:true});
    await suite.pool.query("UPDATE room_cleanup SET retry_at=clock_timestamp() WHERE call_id=$1",[c.id]);
    await clean(lk.media);
    expect(lk.asked.at(-1)).toBe("ListRooms");
    expect(await record(c.id)).toBeUndefined();
    expect(await row("SELECT room_sid,room_nonce,room_ready_at,state FROM calls WHERE id=$1",c.id)).toEqual({room_sid:null,room_nonce:null,room_ready_at:null,state:"accepted"})
  })
  it("repeated slow passes leave a retryable record until a fast pass",async()=>{
    const c=await seeded();
    await due(c,"RM_stale");
    const lk=await liveKit(c.id,"RM_stale",1420);
    for(let i=1;i<=2;i++){
      await clean(lk.media);
      expect(lk.asked).toHaveLength(4*i);
      expect(lk.asked).not.toContain("DeleteRoom")
      expect(await record(c.id)).toEqual({attempts:0,paused:true})
      await suite.pool.query("UPDATE room_cleanup SET retry_at=clock_timestamp() WHERE call_id=$1",[c.id]);
    }
    const fast=await liveKit(c.id,"RM_stale",1);
    await clean(fast.media);expect(fast.asked).toContain("DeleteRoom");
    expect(await record(c.id)).toBeUndefined();
  })
})
