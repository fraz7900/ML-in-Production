// Review of S6a1c: does an event go out when the COMMIT fails or its answer is late? Each case in a scenario of its own,
// every event with its time, its request id and the statement log of the one connection beside it.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { Delivery } from "@src/delivery.js";
import { PairLockScenario, type Role, type User } from "@src/pair-lock-harness.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let scenarios = 0;
const run = (sql: string, ...args: unknown[]) => suite.pool.query(sql, args);
const say = (...parts: unknown[]) => { process.stdout.write(`PROBE ${parts.map((p) => typeof p === "string" ? p : JSON.stringify(p)).join(" ")}\n`); };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  suite = await isolatedDatabase();
  await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  await run(`CREATE FUNCTION probe_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
    IF current_setting('application_name') LIKE 't029\\_slowcommit%' THEN PERFORM pg_advisory_xact_lock(779); END IF;
    RETURN NULL; END $$`);
  await run(`CREATE CONSTRAINT TRIGGER probe_commit AFTER INSERT ON talk_requests DEFERRABLE INITIALLY DEFERRED
    FOR EACH ROW EXECUTE FUNCTION probe_commit()`);
});
afterAll(async () => { await suite?.close(); });

async function scene(roleName: string, act: (s: PairLockScenario, role: Role, a: User, b: User, note: (what: string) => void) => Promise<void>) {
  const s = new PairLockScenario({ ...suite, redisPrefix: `${suite.redisPrefix}${++scenarios}` });
  const from = performance.now();
  const log: string[] = [];
  const note = (what: string) => { log.push(`${Math.round(performance.now() - from)} ${what}`); };
  const [a, b] = await s.users(2);
  await run("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)", [a!.accountId, b!.accountId]);
  const send = Delivery.prototype.event;
  const spy = vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
    note(`EVENT ${body.type} to ${accounts.map((id) => id === b!.accountId ? "b" : id === a!.accountId ? "a" : "somebody else").join()} ${"request" in body ? body.request.id : ""}`);
    return send.call(this, accounts, body, ...rest);
  });
  try { await act(s, s.role(roleName), a!, b!, note); } finally { await s.finish(); spy.mockRestore(); }
  say(roleName, log);
}
const ask = (s: PairLockScenario, role: Role, from: User, to: User, key: string) => s.send(role, "POST", "/v1/talk-requests", from,
  { kind: "practice", language: "en", promptId: "practice_short", to: to.accountId, idempotencyKey: key });
const rows = async (who: User) => JSON.stringify((await run("SELECT id, status FROM talk_requests WHERE requester = $1", who.accountId)).rows);

// Writes down each transaction statement, and holds back the answer to COMMIT when `late` is set.
function watch(role: Role, note: (what: string) => void, late = 0, before?: (sql: string) => Promise<void>) {
  role.pool.on("connect", (client: any) => {
    const query = client.query;
    client.query = (...args: any[]) => {
      const text: string = typeof args[0] === "string" ? args[0] : args[0]?.text ?? "";
      const short = /^(BEGIN|COMMIT|ROLLBACK)/.test(text) ? text : /INSERT INTO talk_requests/.test(text) ? "INSERT request" : undefined;
      const answer = query.apply(client, args);
      if (!short || !answer?.then) return answer;
      note(`-> ${short}`);
      return answer.then(async (result: any) => {
        note(`<- ${short} ${result.command}`);
        if (short === "COMMIT" && late) await sleep(late);
        if (before) await before(short);
        return result;
      }, (error: any) => { note(`!! ${short} ${error.code}`); throw error; });
    };
  });
}

it("the COMMIT waits in the database until the limit", async () => {
  await scene("slowcommit", async (s, role, a, b, note) => {
    watch(role, note);
    await s.hold(s.role("holder"), ["SELECT pg_advisory_xact_lock(779)"]);
    note("ask");
    const reply = await ask(s, role, a, b, randomUUID());
    note(`reply ${reply.statusCode} rows ${await rows(a)}`);
    await sleep(300);
  });
});

it("the COMMIT is done, its answer comes 3.5 s later", async () => {
  await scene("latecommit", async (s, role, a, b, note) => {
    watch(role, note, 3_500);
    const key = randomUUID();
    note("ask");
    const reply = await ask(s, role, a, b, key);
    note(`reply ${reply.statusCode} rows ${await rows(a)}`);
    await sleep(1_500);
    const again = await ask(s, role, a, b, key);
    note(`again ${again.statusCode} ${again.json().id} ${again.json().status}`);
    await sleep(300);
  });
});

it("no connection is free after the place was got", async () => {
  await scene("nopool", async (s, role, a, b, note) => {
    // The first look ends with ROLLBACK: from that moment on the test keeps every connection.
    const held: any[] = [];
    let looks = 0;
    watch(role, note, 0, async (short) => {
      if (short !== "ROLLBACK" || ++looks !== 2) return; // the first one ends the look-up of the sign-in
      for (let i = 0; i < 9; i += 1) held.push(await role.pool.connect());
      // The tenth is the one that the first look is about to give back; whoever stands first in the line gets it.
      void role.pool.connect().then((client) => { held.push(client); });
    });
    const key = randomUUID();
    note("ask");
    const from = performance.now();
    const reply = await ask(s, role, a, b, key);
    note(`reply ${reply.statusCode} took ${Math.round(performance.now() - from)} rows ${await rows(a)}`);
    for (const client of held) client.release();
    await sleep(200);
    const again = await ask(s, role, a, b, key);
    note(`again ${again.statusCode} in use ${role.pool.totalCount - role.pool.idleCount}`);
    expect([reply.statusCode, again.statusCode]).toEqual([503, 201]);
  });
});
