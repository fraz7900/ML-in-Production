import {change} from "../../projects/yaarian/services/backend/src/delivery.js"
import {RateLimiter} from "../../projects/yaarian/services/backend/src/limits.js"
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


  it("a busy delivery queue can legitimately suppress voip before rung",async()=>{
    const [caller,callee]=[await people.person(),await people.person()];
    const friendshipId=await people.enabled(caller,callee);
    const gate=Promise.withResolvers(),started=Promise.withResolvers(),done=Promise.withResolvers();
    await change(suite.pool,async(db,deliver)=>deliver([callee.accountId],async()=>{started.resolve();await gate.promise}));
    await started.promise;
    try {
      const {id}=(await people.send("POST","/v1/calls",caller,{friendshipId})).json()
      expect((await people.action(callee,id,"accept")).statusCode).toBe(200)
      await change(suite.pool,async(db,deliver)=>deliver([callee.accountId],()=>done.resolve()));
      gate.resolve();await done.promise;
      expect(await state({id})).toBe("accepted")
      expect(events.mock.calls.some(([ids,v])=>ids.includes(callee.accountId)&&v.callId===id&&v.type==="call.accepted")).toBe(true)
      expect(pushes[1].mock.calls.some(([id])=>id===callee.accountId)).toBe(true)
    }finally{gate.resolve()}
  })
  it("exact list and recheck comparison",async()=>{
    const limit=vi.spyOn(RateLimiter.prototype,"check").mockResolvedValue()
    const prev=`SELECT c.id, f.cause, f.who AS by FROM calls c CROSS JOIN LATERAL (
    SELECT x.cause, x.who FROM (
      SELECT 1 AS rank, 'blocked' AS cause, blocker AS who FROM blocks
        WHERE (blocker = c.caller AND target = c.callee) OR (blocker = c.callee AND target = c.caller)
      UNION ALL SELECT 2, CASE WHEN status = 'closed' THEN 'hangup' ELSE 'staff' END, id FROM accounts
        WHERE id IN (c.caller, c.callee) AND (status <> 'active' OR NOT declared_adult)
      UNION ALL SELECT 3, 'staff', account_id FROM call_kind_restrictions WHERE account_id IN (c.caller, c.callee)
        AND kind = c.kind AND (restricted_until IS NULL OR restricted_until > clock_timestamp())
      UNION ALL SELECT 4, 'staff', NULL WHERE c.kind = 'practice'
        AND NOT EXISTS (SELECT 1 FROM call_kind_switches WHERE kind = c.kind AND enabled)
    ) x ORDER BY x.rank, x.who = c.caller DESC LIMIT 1) f
  WHERE c.state IN ('ringing','accepted') AND c.id > $1 AND ($2::text IS NULL OR c.id = $2) ORDER BY c.id LIMIT 25`,current=`WITH c AS MATERIALIZED (SELECT id, caller, callee, kind FROM calls
    WHERE state IN ('ringing','accepted') AND id > $1 AND ($2::text IS NULL OR id = $2))
  SELECT c.id, f.cause, f.who AS by FROM c CROSS JOIN LATERAL (
    SELECT x.cause, x.who FROM (
      SELECT 1 AS rank, 'blocked' AS cause, blocker AS who FROM blocks
        WHERE (blocker = c.caller AND target = c.callee) OR (blocker = c.callee AND target = c.caller)
      UNION ALL SELECT 2, CASE WHEN status = 'closed' THEN 'hangup' ELSE 'staff' END, id FROM accounts
        WHERE id IN (c.caller, c.callee) AND (status <> 'active' OR NOT declared_adult)
      UNION ALL SELECT 3, 'staff', account_id FROM call_kind_restrictions WHERE account_id IN (c.caller, c.callee)
        AND kind = c.kind AND (restricted_until IS NULL OR restricted_until > clock_timestamp())
      UNION ALL SELECT 4, 'staff', NULL WHERE c.kind = 'practice'
        AND NOT EXISTS (SELECT 1 FROM call_kind_switches WHERE kind = c.kind AND enabled)
    ) x ORDER BY x.rank, x.who = c.caller DESC LIMIT 1) f
  ORDER BY c.id LIMIT 25`
    let seed=123;
    const rnd=n=>{seed=(1664525*seed+1013904223)>>>0;return Math.floor(seed*n/2**32)}
    const ids=[];
    const q=async(sql,args=[])=>(await suite.pool.query(sql,args)).rows;
    try {
      for(let i=0;i<54;i++){
        const c=i%5===0?await people.friendCall(i%2?"ringing":"accepted"):await people.practiceCall()
        ids.push(c.id)
        if(i%7===0)await people.action(c.callee,c.id,"end")
        for(const [p,o] of [[c.caller,c.callee],[c.callee,c.caller]]){
          if(!rnd(4)) await q("INSERT INTO blocks VALUES ($1,$2)",[p.accountId,o.accountId]);
          if(!rnd(5)) await q("UPDATE accounts SET status='suspended' WHERE id=$1",[p.accountId]);
          if(!rnd(7)) await q("UPDATE accounts SET declared_adult=false WHERE id=$1",[p.accountId]);
          if(!rnd(3)) await q("INSERT INTO call_kind_restrictions VALUES ($1,'practice',clock_timestamp()+$2 * interval '1 hour')",[p.accountId,[-1,1,null][rnd(3)]]);
        }
      }
      let n=0;
      for(const mode of ["on","off","absent"]){
        if(mode==="off")await q("UPDATE call_kind_switches SET enabled=false WHERE kind='practice'");
        if(mode==="absent")await q("DELETE FROM call_kind_switches WHERE kind='practice'");
        for(const key of ["",...ids,"zzzz"]){
          for(const params of [[key,null],["",key],[key,key],[key,ids[rnd(ids.length)]]]){
            const a=await q(prev,params),b=await q(current,params);
            expect(b).toEqual(a);n++;
          }
        }
      }
      console.log("matched",n)
    }finally{limit.mockRestore()}
  })
})
