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

  const stored = async (c) => (await suite.pool.query("SELECT 1 FROM blocks WHERE blocker=$1 AND target=$2",[c.caller.accountId,c.callee.accountId])).rowCount;
  const waitFor = async pid => {
    let waiter;
    await expect.poll(async()=> waiter=await waiting(pid),{interval:10,timeout:2400}).toBeDefined();
    return waiter
  };
  const make = async () => {
    const call = await people.friendCall("accepted"); await rung(call);
    const {sid,nonce}=await row("SELECT room_sid sid,room_nonce nonce FROM calls WHERE id=$1",call.id);
    const identity={callee:newOpaqueId("cp")};
    await suite.pool.query("INSERT INTO call_participants VALUES ($1,$2,$3)",[call.id,call.callee.accountId,identity.callee]);
    return {...call,sid,nonce,identity}
  }
  const operate = async (op,c) => {
    if(op==="join") return processInboxEvent({...services,media:{...idleMedia,rooms:async()=>[{name:c.id,sid:c.sid,metadata:c.nonce}]}},(await insertJoin(suite.pool,c)).id);
    if(op==="end") return (await people.action(c.callee,c.id,"end")).statusCode;
    if(op==="token") return (await people.send("POST","/v1/calls/"+c.id+"/token",c.callee)).statusCode;
    return clean(idleMedia)
  }
  const trigger = async (gate,c,op) => {
    const table={join:"livekit_inbox",end:"calls",token:"calls",block:"blocks"}[op];
    const cond={join:"OLD.room_name",end:"NEW.id",token:"NEW.id",block:"NEW.blocker"}[op];
    const key=op==="block"?c.caller.accountId:c.id;
    await gate.query("SELECT pg_advisory_lock(hashtext($1), 11)",[suite.redisPrefix])
    await suite.pool.query(`CREATE FUNCTION f${i}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
      PERFORM pg_advisory_xact_lock(hashtext('${suite.redisPrefix}'),11); RETURN NEW; END $$;
      CREATE TRIGGER gate${i} AFTER ${op==="block"?"INSERT":"UPDATE"} ON ${table} FOR EACH ROW
      WHEN (${cond}='${key}') EXECUTE FUNCTION f${i}()`); i++
  }
  let i=0;
  for (const op of ["end","token","join","cleanup"]) for (const order of ["first","waiting","block"]) {
    if (op==="cleanup" && order==="first") continue
    it(order+" vs "+op,async()=>{
      const c=await make(), g=await suite.pool.connect();
      if(op==="cleanup") await due(c,null);
      try {
        const pid=await own(g);
        if(order==="waiting"){
          await g.query("BEGIN"); await g.query("SELECT id FROM calls WHERE id=$1 FOR NO KEY UPDATE",[c.id])
        } else await trigger(g,c,order==="block"?"block":op);
        const block=()=>Promise.resolve(people.block(c.caller,c.callee));
        const first=order==="block"?block():operate(op,c);
        const waiter=await waitFor(pid);
        const next=order==="block"?operate(op,c):block();
        if(op==="cleanup"){
          if(order==="block") await next;
          else {expect((await next).statusCode).toBe(204);expect(await stored(c)).toBe(1)}
        } else {
          await waitFor(waiter);expect(await stored(c)).toBe(0)
        }
        await g.query("ROLLBACK");await g.query("SELECT pg_advisory_unlock_all()");
        const [a,b]=await Promise.all([first,next]);
        expect([204,503]).toContain((order==="block"?a:b).statusCode)
        expect(await stored(c)).toBe(1);
        await pass();await pass();
        expect(await state(c)).toBe("ended");
        await expect.poll(()=>ended(c)).toEqual(both(c))
        const ends=events.mock.calls.filter(([,v])=>v.callId===c.id&&v.type==="call.ended");
        for(const [,v] of ends)expect(v).toEqual({type:"call.ended",callId:c.id,reason:"hangup"})
        console.log(order,op,order==="block"?b:a);
      } finally {await g.query("ROLLBACK");await g.query("SELECT pg_advisory_unlock_all()");g.release()}
    })
  }
  it("repair held, block visible before release, join denied, then one hangup per side",async()=>{
    const c=await make();await due(c,c.sid);
    const gate=Promise.withResolvers(), arrived=Promise.withResolvers();
    const cleaning=clean({...idleMedia,probe:async()=>{arrived.resolve();await gate.promise;return {sid:c.sid,nonce:c.nonce}}});
    await arrived.promise;
    try {
      const start=performance.now(); expect((await people.block(c.caller,c.callee)).statusCode).toBe(204);
      expect(await stored(c)).toBe(1);console.log("visible ms",performance.now()-start)
      expect(await state(c)).toBe("accepted");await pass();expect(await state(c)).toBe("accepted");
    }finally{gate.resolve();await cleaning}
    expect(await operate("join",c)).toBe("denied")
    await pass();await pass();await expect.poll(()=>ended(c)).toEqual(both(c));
    expect(events.mock.calls.filter(([ids,v])=>ids.includes(c.callee.accountId)&&v.type==="block.applied")).toHaveLength(0)
  })
  it("own longest old cleanup, old token waiter, same pair live again",async()=>{
    const c=await make();
    expect(await operate("end",c)).toBe(200);
    const ring=await people.send("POST","/v1/calls",c.caller,{friendshipId:c.friendshipId});
    expect(ring.statusCode).toBe(201);
    const id=ring.json().id;
    expect((await people.action(c.callee,id,"accept")).statusCode).toBe(200);
    await due(c,null);
    // REVIEW: the longest allowed case: a released create record as well, and answers just under the 2 s of a request.
    await suite.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1,$2,'repair','released')",[c.id,newOpaqueId("room")]);
    const lk=await liveKit(c.id,c.sid,1900,true);
    let pid;
    const pool={query:suite.pool.query.bind(suite.pool),connect:async()=>{const db=await suite.pool.connect();pid=await own(db);return db}}
    const repair=clean(lk.media,{pool});
    await expect.poll(()=>lk.asked.length).toBeGreaterThan(0)
    const token=operate("token",c);
    const holder=await waitFor(pid)
    const start=performance.now(),block=Promise.resolve(people.block(c.caller,c.callee));
    await waitFor(holder);
    await expect.poll(()=>stored(c),{interval:25,timeout:11200}).toBe(1)
    const elapsed=performance.now()-start;
    console.log("older cleanup",elapsed,lk.asked,await token,(await block).statusCode,await state({id}));
    await repair;expect(elapsed).toBeLessThan(6500)
  })
});
