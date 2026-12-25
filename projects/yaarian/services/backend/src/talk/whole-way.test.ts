// T-041 S6d1 (design t041-s6-design.md section 11, test 15): a practice call made by asking and accepting, through the
// real routes, two sockets, the app's own loops and its webhook listener, with both tokens given out, then each way it
// can end. What S5's tests prove for a call put in by SQL is not written again here: which cause and which person count
// (calls-must-end.test.ts), the loop's own timer and failures (calls-must-end-app.test.ts), every fact the token and the
// join check need (rooms-kind.test.ts), a block against an ordinary end for friend calls (calls-end-twin.test.ts). New
// is only that the call comes from a yes. The room service is the stand-in of the other tests.
import { randomUUID } from "node:crypto";

import { RegisterResponse } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "../app.js";
import { postSigned } from "../join-fixtures.js";
import { RateLimiter } from "../limits.js";
import { againOn503, callPeople, type Person } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { roomStub } from "../test-room-media.js";

type Side = "caller" | "callee";
interface Made { id: string; requestId: string; caller: Person; callee: Person }
type Cause = (call: { caller: Person; callee: Person; id?: string }) => Promise<unknown>;
// `by` is the person whose act or account ends the call; `twin` says that the other one must not be able to tell the end
// from that person's own hang-up; `newOne` is the account that `by` has afterwards.
interface Ending { name: string; by: Side | null; endKind: string; twin: boolean; cause: Cause }

describe.skipIf(skipDbTests)("T-041 S6d1 the whole way of a practice call (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let port: number;
  const stub = roomStub();
  const lines: string[] = [];
  const sockets: WebSocket[] = [];
  const sql = (text: string, args: unknown[] = []) => suite.pool.query(text, args);
  beforeAll(async () => {
    // The closings and the third persons are more accounts than the limit of a minute allows.
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = buildApp({ config: { ...suite.config, LIVEKIT_WEBHOOK_ENABLED: true, LIVEKIT_WEBHOOK_PORT: 0 }, pool: suite.pool,
      redisPrefix: suite.redisPrefix, media: stub.media, maintenance: true, log: (line) => { lines.push(line); },
      push: { standard: async () => undefined, voip: async () => undefined } });
    port = await startServer(app, 0);
    people = callPeople(app, suite.pool);
    await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    // Every clean-up that is recorded, also one that is done and gone a moment later.
    await sql(`CREATE TABLE test_cleanups (call_id text);
      CREATE FUNCTION test_note() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
        INSERT INTO test_cleanups VALUES (NEW.call_id); RETURN NEW; END $$;
      CREATE TRIGGER test_note BEFORE INSERT ON room_cleanup FOR EACH ROW EXECUTE FUNCTION test_note()`);
  }, 60_000);
  afterAll(async () => {
    for (const socket of sockets) socket.close();
    await app?.close();
    await suite?.close();
    vi.restoreAllMocks();
  }, 30_000);

  // Also after a row that failed: the next one starts with the kind on.
  afterEach(() => sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'"));

  async function ready(person: Person) {
    await sql("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = $1",
      [person.accountId]);
    return person;
  }
  const person = async () => ready(await people.person());
  async function socketOf(who: Person) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", who.sessionToken]);
    const frames: Array<Record<string, unknown>> = [];
    socket.addEventListener("message", (event) => frames.push(JSON.parse(String(event.data)) as Record<string, unknown>));
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    sockets.push(socket);
    return frames;
  }
  async function ask(from: Person, to: Person) {
    const reply = await people.send("POST", "/v1/talk-requests", from, { kind: "practice", language: "en",
      promptId: "practice_short", to: to.accountId, idempotencyKey: randomUUID() });
    expect(reply.statusCode).toBe(201);
    return reply.json<{ id: string }>().id;
  }
  const yes = (who: Person, requestId: string) =>
    people.send("POST", `/v1/talk-requests/${requestId}/actions`, who, { requestId, action: "accept" });
  const token = (who: Person, id: string) => people.send("POST", `/v1/calls/${id}/token`, who);
  const row = async (id: string) => (await sql("SELECT state, end_kind FROM calls WHERE id = $1", [id])).rows[0];
  const count = async (text: string, id: string) => (await sql(text, [id])).rowCount;

  // Asked, accepted, both sockets told, and a token for each.
  async function call() {
    const [caller, callee] = [await person(), await person()];
    const frames = { caller: await socketOf(caller), callee: await socketOf(callee) };
    const requestId = await ask(caller, callee);
    const reply = await yes(callee, requestId);
    expect(reply.statusCode).toBe(200);
    const made: Made = { id: reply.json<{ id: string }>().id, requestId, caller, callee };
    const identities = await Promise.all([caller, callee].map(async (who) => {
      const given = await token(who, made.id);
      expect(given.statusCode).toBe(200);
      const claims = given.json<{ token: string }>().token.split(".")[1]!;
      return (JSON.parse(Buffer.from(claims, "base64url").toString()) as { sub: string }).sub;
    }));
    await expect.poll(() => [frames.caller, frames.callee].map((got) => got.some((f) => f.type === "call.accepted")))
      .toEqual([true, true]);
    return { made, frames, identities };
  }
  // A join of this identity as LiveKit reports it; the listener works it off and refuses it.
  async function joinRefused(id: string, identity: string) {
    const from = lines.length;
    const event = { id: `EV_${randomUUID()}`, event: "participant_joined", createdAt: Math.floor(Date.now() / 1000),
      room: { name: id, sid: `RM_${id}` }, participant: { identity, sid: `PA_${randomUUID()}` } };
    expect((await postSigned(app.webhookAddress()!.port, event)).status).toBe(204);
    await expect.poll(() => lines.slice(from).filter((line) => line.includes('"join_refused"')).length).toBe(1);
  }
  // Events and replies with what differs between two calls by nature replaced.
  const plain = (value: unknown, made: Made, other: Side) => JSON.stringify(value)
    .replaceAll(made.id, "<call>").replaceAll(made.requestId, "<request>")
    .replaceAll(made[other].accountId, "<other>").replaceAll(made[other === "caller" ? "callee" : "caller"].accountId, "<by>")
    .replaceAll(/evt_[\w-]+/g, "<event>").replaceAll(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "<time>");

  const status = (side: Side, value: string): Cause => (c) =>
    sql("UPDATE accounts SET status = $2 WHERE id = $1", [c[side].accountId, value]);
  const restrict = (side: Side): Cause => (c) =>
    sql("INSERT INTO call_kind_restrictions (account_id, kind) VALUES ($1, 'practice')", [c[side].accountId]);
  const block = (side: Side): Cause => async (c) => {
    expect((await people.block(c[side], c[side === "caller" ? "callee" : "caller"])).statusCode).toBe(204);
  };
  let newAccount: Person;
  const close = (side: Side): Cause => async (c) => {
    const register = await people.closing(c[side]);
    const reply = await againOn503(register);
    expect(reply.statusCode).toBe(201);
    newAccount = await ready(RegisterResponse.parse(reply.json()));
  };
  const switchOff: Cause = () => sql("UPDATE call_kind_switches SET enabled = false WHERE kind = 'practice'");
  // The planned end comes one second from now.
  const timeUp: Cause = (c) => sql(`UPDATE calls SET created_at = created_at - interval '1799 seconds',
    accepted_at = accepted_at - interval '1799 seconds', planned_end_at = planned_end_at - interval '1799 seconds'
    WHERE id = $1`, [c.id]);
  const hangUp = (side: Side): Cause => async (c) => {
    expect([200, 503]).toContain((await people.action(c[side], c.id!, "end")).statusCode);
  };

  // What the person who did not act gets from the moment of the ending: the events, then the reads and the tries.
  async function seenBy(made: Made, frames: Array<Record<string, unknown>>, other: Side, from: number) {
    await expect.poll(async () => (await sql("SELECT 1 FROM room_cleanup WHERE call_id = $1", [made.id])).rowCount,
      { timeout: 10_000 }).toBe(0);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const who = made[other];
    const replies = [];
    for (const reply of [await people.send("GET", `/v1/calls/${made.id}`, who), await people.action(who, made.id, "end"),
      await token(who, made.id), await people.send("GET", `/v1/talk-requests/${made.requestId}`, who)]) {
      replies.push([reply.statusCode, reply.json()]);
    }
    return plain({ events: frames.slice(from), replies }, made, other);
  }
  // Ends a fresh call so, and checks what holds for every ending.
  async function ends({ name, by, endKind, cause }: Ending) {
    const { made, frames, identities } = await call();
    const other: Side = by === "caller" ? "callee" : "caller";
    const from = frames[other].length;
    const started = Date.now();
    await cause(made);
    await expect.poll(() => row(made.id), { timeout: 5_000 - (Date.now() - started), message: name })
      .toEqual({ state: "ended", end_kind: endKind });
    await expect.poll(() => frames[other].slice(from).some((frame) => frame.type === "call.ended")).toBe(true);
    for (const who of [made.caller, made.callee]) {
      const refused = await token(who, made.id);
      expect([401, 403, 409]).toContain(refused.statusCode);
      expect(refused.json()).not.toHaveProperty("token");
    }
    // Before any join is reported: a refused join records a clean-up of its own.
    expect(await count("SELECT 1 FROM test_cleanups WHERE call_id = $1", made.id)).toBeGreaterThan(0);
    for (const identity of identities) await joinRefused(made.id, identity);
    await expect.poll(() => stub.rooms.has(made.id), { timeout: 10_000 }).toBe(false);
    return { made, seen: await seenBy(made, frames[other], other, from) };
  }
  // Whatever the cause left behind is taken away, and each of the two starts a new call with a third person.
  async function bothCallAgain(made: Made, closed: Side | null) {
    const both = [closed === "caller" ? newAccount : made.caller, closed === "callee" ? newAccount : made.callee];
    const ids = both.map((who) => who.accountId);
    await sql("UPDATE accounts SET status = 'active' WHERE id = ANY($1) AND status IN ('suspended','banned')", [ids]);
    await sql("DELETE FROM call_kind_restrictions WHERE account_id = ANY($1)", [ids]);
    await sql("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    for (const who of both) {
      const third = await person();
      expect((await yes(third, await ask(who, third))).statusCode).toBe(200);
    }
  }

  const ENDINGS: Ending[] = [
    { name: "a suspension", by: "callee", endKind: "staff", twin: true, cause: status("callee", "suspended") },
    { name: "a ban", by: "caller", endKind: "staff", twin: true, cause: status("caller", "banned") },
    { name: "a restriction", by: "callee", endKind: "staff", twin: true, cause: restrict("callee") },
    { name: "the switch", by: null, endKind: "staff", twin: false, cause: switchOff },
    { name: "a block by the caller", by: "caller", endKind: "blocked", twin: true, cause: block("caller") },
    { name: "a block by the person asked", by: "callee", endKind: "blocked", twin: true, cause: block("callee") },
    { name: "a closing of the caller", by: "caller", endKind: "hangup", twin: true, cause: close("caller") },
    { name: "a closing of the person asked", by: "callee", endKind: "hangup", twin: true, cause: close("callee") },
    { name: "the time", by: null, endKind: "time_up", twin: false, cause: timeUp },
  ];
  // The ordinary end, by either of the two: what each other end that a person must not notice is compared with.
  const ordinary = {} as Record<Side, string>;
  it.each(["caller", "callee"] as const)("ends by the %s's own hang-up, and both can call again", async (side) => {
    const { made, seen } = await ends({ name: "hang-up", by: side, endKind: "hangup", twin: true, cause: hangUp(side) });
    ordinary[side] = seen;
    await bothCallAgain(made, null);
  });

  it.each(ENDINGS)("ends by $name within 5 s as $endKind, and both can call again", async (ending) => {
    const { made, seen } = await ends(ending);
    if (ending.twin) expect(seen).toBe(ordinary[ending.by!]);
    await bothCallAgain(made, ending.name.startsWith("a closing") ? ending.by : null);
  });

  // The personal switch decides what may be asked, not the yes to what was asked before (T-041 S6e1).
  it("still accepts a shown request after the person asked has switched practice requests off", async () => {
    const [caller, callee] = [await person(), await person()];
    const requestId = await ask(caller, callee);
    expect((await people.send("PUT", "/v1/me/practice", callee, { requestsOn: false })).statusCode).toBe(200);
    expect((await yes(callee, requestId)).statusCode).toBe(200);
  });

  // The same causes against a request that is still open: the yes makes no call.
  // What the yes answers after each cause, and how the request is left. A cause that SQL alone writes (suspension, ban,
  // bar, switch) does not touch the request: the yes is refused at that moment, and the request runs out by itself. A block
  // and a closing go through the routes, which end the request in their own transaction.
  const OPEN_AFTER: Record<string, [number, string, string]> = {
    "a suspension": [401, "unauthorized", "pending"], // the person who says yes is suspended
    "a ban": [409, "not_available", "pending"], // the one who asked is banned
    "a restriction": [409, "practice_off", "pending"], // the person who says yes is barred
    "the switch": [409, "practice_off", "pending"],
    "a block by the caller": [409, "conflict", "withdrawn_block"],
    "a block by the person asked": [409, "conflict", "withdrawn_block"],
    "a closing of the caller": [409, "conflict", "withdrawn_closed"],
    "a closing of the person asked": [401, "unauthorized", "withdrawn_closed"], // their sign-in is gone with the account
  };

  it.each(ENDINGS.filter((ending) => ending.name !== "the time"))("makes no call of an open request after $name",
    async ({ name, cause }) => {
      const [caller, callee] = [await person(), await person()];
      const requestId = await ask(caller, callee);
      await cause({ caller, callee });
      const reply = await yes(callee, requestId);
      const [left] = (await suite.pool.query<{ status: string }>("SELECT status FROM talk_requests WHERE id = $1", [requestId])).rows;
      expect([reply.statusCode, reply.json<{ error: string }>().error, left?.status]).toEqual(OPEN_AFTER[name]);
      expect(await count("SELECT 1 FROM calls WHERE talk_request_id = $1", requestId)).toBe(0);
    });
});
