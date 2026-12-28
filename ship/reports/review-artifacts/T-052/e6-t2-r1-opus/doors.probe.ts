// Q1, Q2, Q6: every door and action, both sides, eight stored forms of a call, nine ways a pair ends, 47 and 49 hours by
// aged rows and the real advanceLine. The transcript of the open and 47-hour cases is written, to be compared with the
// run under O_FAULT=base.
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";

import { CALL_VIEW_HEADER, CALL_VIEW_HEADER_VALUE, CLIENT_VERSION_HEADER, newOpaqueId } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import type { Media } from "@src/rooms/media.js";
import { advanceLine } from "@src/safety/erase/line.js";
import { callPeople, type Person, type TestCall } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const fault = process.env.O_FAULT ?? "none";
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
let asked: string[] = [];
const transcript: Record<string, unknown> = {};
const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;

beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  const probe: Media["probe"] = async (id) => (await suite.pool.query<{ nonce: string; sid: string }>(
    "SELECT room_nonce AS nonce, room_sid AS sid FROM calls WHERE id = $1 AND room_nonce IS NOT NULL", [id])).rows[0] ?? null;
  const media = Object.fromEntries(Object.entries({ ...idleMedia, probe }).map(([name, run]) => [name, (...args: unknown[]) => {
    asked = [...asked, name];
    return (run as (...all: unknown[]) => unknown)(...args);
  }])) as unknown as Media;
  app = buildApp({ ...suite, media, config: { ...suite.config, FRIEND_CALLS_ENABLED: true, CALL_RING_TIMEOUT_SECONDS: 60 } });
  people = callPeople(app, suite.pool);
});
afterAll(async () => {
  writeFileSync(new URL(`./doors-${fault}.json`, import.meta.url), JSON.stringify(transcript, null, 1));
  try { await app?.close(); } finally { await suite?.close(); }
});

type Side = "caller" | "callee";
const both: Side[] = ["caller", "callee"];
const live = new Set(["ringing", "accepted"]);
const states = ["ringing", "accepted", "ended", "expired", "declined", "cancelled", "cleanup", "provisioning"] as const;
const other = (side: Side): Side => side === "caller" ? "callee" : "caller";

async function make(state: typeof states[number]): Promise<TestCall & { friendshipId: string }> {
  const ringing = ["ringing", "expired", "declined", "cancelled"].includes(state);
  const call = await people.friendCall(ringing ? "ringing" : "accepted") as TestCall & { friendshipId: string };
  const ok = async (by: Person, name: string) => expect((await people.action(by, call.id, name)).statusCode).toBe(200);
  if (state === "declined") await ok(call.callee, "decline");
  if (state === "cancelled") await ok(call.caller, "cancel");
  if (state === "expired") {
    await people.ringOut(suite.pool, call.id);
    expect((await people.action(call.caller, call.id, "cancel")).statusCode).toBe(409);
  }
  if (["ended", "cleanup", "provisioning"].includes(state)) await ok(call.caller, "end");
  if (state === "cleanup") {
    await sql("INSERT INTO room_cleanup (call_id, attempts, retry_at) VALUES ($1, 3, now() + interval '1 day')", [call.id]);
  }
  if (state === "provisioning") {
    await sql("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, $2, 'accept', 'ambiguous')", [call.id, newOpaqueId("room")]);
  }
  return call;
}

const bar = (who: Person, status: string) => sql("UPDATE accounts SET status = $2, status_reason = 'rules' WHERE id = $1", [who.accountId, status]);
const erase = async (who: Person) => expect((await people.send("DELETE", "/v1/account", who)).statusCode).toBe(200);
// [name, the act, who can still ask, also for a live call]
const ends: Array<[string, (call: TestCall) => Promise<unknown>, Side[], boolean]> = [
  ["caller blocks", (c) => people.block(c.caller, c.callee), both, true],
  ["callee blocks", (c) => people.block(c.callee, c.caller), both, true],
  ["removed", (c) => sql("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [c.friendshipId]), both, true],
  ["caller deletes", (c) => erase(c.caller), ["callee"], true],
  ["callee deletes", (c) => erase(c.callee), ["caller"], true],
  ["caller suspended", (c) => bar(c.caller, "suspended"), ["callee"], false],
  ["callee banned", (c) => bar(c.callee, "banned"), ["caller"], false],
  ["callee deletes while suspended", async (c) => { await bar(c.callee, "suspended"); await erase(c.callee); }, ["caller"], false],
  ["both delete", async (c) => { await erase(c.callee); await erase(c.caller); }, [], false],
];

async function age(call: TestCall, hours: number) {
  const ids = [call.caller.accountId, call.callee.accountId];
  await sql("UPDATE friendships SET removed_at = removed_at - $2 * interval '1 hour' WHERE id = $1", [call.friendshipId, hours]);
  await sql("ALTER TABLE accounts DISABLE TRIGGER accounts_set_barred_at");
  await sql(`UPDATE accounts SET closed_at = closed_at - $2 * interval '1 hour', barred_at = barred_at - $2 * interval '1 hour'
    WHERE id = ANY($1)`, [ids, hours]);
  await sql("ALTER TABLE accounts ENABLE TRIGGER accounts_set_barred_at");
  await sql("UPDATE account_erasures SET asked_at = asked_at - $2 * interval '1 hour' WHERE account_id = ANY($1)", [ids, hours]);
}

// Another sign-in of the same person, which accepted nothing.
async function secondSession(who: Person): Promise<Person> {
  const last = who.sessionToken.at(-1) === "A" ? "Q" : "A";
  const sessionToken = `${who.sessionToken.slice(0, -1)}${last}` as Person["sessionToken"];
  await sql("INSERT INTO sessions (token_hash, account_id, expires_at) VALUES ($1, $2, now() + interval '1 day') ON CONFLICT DO NOTHING",
    [createHash("sha256").update(sessionToken).digest("hex"), who.accountId]);
  return { ...who, sessionToken };
}

type Ask = [string, HTTPMethods, string, ((id: string) => object) | undefined, Record<string, string>?];
const actions = ["accept", "decline", "cancel", "end"] as const;
const asks: Ask[] = [
  ["read", "GET", "", undefined],
  ["read v2, old app", "GET", "", undefined, { [CALL_VIEW_HEADER]: CALL_VIEW_HEADER_VALUE, [CLIENT_VERSION_HEADER]: "0.0.1" }],
  ["head", "HEAD", "", undefined],
  ["token", "POST", "/token", undefined],
  ["token, old app", "POST", "/token", undefined, { [CLIENT_VERSION_HEADER]: "0.0.1" }],
  ...actions.map((action): Ask => [action, "POST", "/actions", (id) => ({ callId: id, action })]),
  ["end, old app", "POST", "/actions", (id) => ({ callId: id, action: "end" }), { [CLIENT_VERSION_HEADER]: "0.0.1", [CALL_VIEW_HEADER]: CALL_VIEW_HEADER_VALUE }],
];
const knock = async (by: Person, id: string, [, method, path, body, headers]: Ask) => {
  const reply = await app.inject({ method, url: `/v1/calls/${id}${path}`, ...(body ? { payload: body(id) } : {}),
    headers: { authorization: `Bearer ${by.sessionToken}`, ...headers } });
  return { status: reply.statusCode, body: reply.body, headers: Object.entries(reply.headers).filter(([name]) => name !== "date") };
};
const stored = (id: string) => sql(`SELECT to_jsonb(c) AS c, (SELECT jsonb_agg(to_jsonb(p)) FROM call_participants p WHERE call_id = c.id) AS p,
  (SELECT to_jsonb(r) FROM room_cleanup r WHERE call_id = c.id) AS r, (SELECT to_jsonb(v) FROM room_provisioning v WHERE call_id = c.id) AS v
  FROM calls c WHERE c.id = $1`, [id]);

const clean = (value: unknown, call: TestCall) => [[call.id, "CALL"], [call.friendshipId!, "FRIENDSHIP"], [call.caller.accountId, "CALLER"],
  [call.callee.accountId, "CALLEE"]].reduce((text, [from, to]) => text!.replaceAll(from!, to!), JSON.stringify(value))!
  .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, "TIME").replace(/eyJ[\w.-]+/g, "JWT").replace(/\["content-length","\d+"\]/g, '"LENGTH"');

const seen = { unknown: 0, compared: 0 };
it.each(states)("a call stored as %s", async (state) => {
  const cases = [["open", async () => undefined, both, true] as typeof ends[number], ...ends];
  for (const [name, end, viewers, alsoLive] of cases) {
    if (live.has(state) && !alsoLive) continue;
    for (const hours of name === "open" ? [0] : [47, 49]) {
      const call = await make(state);
      await end(call);
      await age(call, hours);
      expect((await advanceLine(suite.pool)).status).toBe("ok");
      const key = `${state} / ${name} / ${hours}`;
      const before = await stored(call.id);
      asked = [];
      for (const side of viewers) {
        const askers: Array<[string, Person]> = [[side, call[side]], [`${side}, other sign-in`, await secondSession(call[side])]];
        for (const [who, by] of askers) {
          for (const ask of asks) {
            const reply = await knock(by, call.id, ask);
            const label = `${key} / ${who} / ${ask[0]}`;
            if (hours === 49 && fault === "none") {
              seen.unknown += 1;
              expect(reply.status, label).toBe(404);
              expect(reply, label).toEqual(await knock(by, newOpaqueId("call"), ask));
            } else if (hours !== 49) {
              seen.compared += 1;
              transcript[label] = JSON.parse(clean(reply, call));
            }
          }
        }
      }
      if (hours === 49 && fault === "none") {
        expect(await stored(call.id), key).toEqual(before);
        expect(asked, key).toEqual([]);
      } else if (hours !== 49) {
        transcript[`${key} / asked`] = asked;
        transcript[`${key} / stored`] = (await stored(call.id))[0].c.state;
      }
      // The closed side: its sign-in is over, for the call and for an id that never was.
      for (const side of both.filter((one) => !viewers.includes(one))) {
        for (const ask of asks) {
          const mine = await knock(call[side], call.id, ask);
          expect(ask[0] === "head" ? [404] : /suspended|banned/.test(name) && !name.includes("deletes") ? [403] : [401], `${key} / ${side} is gone / ${ask[0]}`).toContain(mine.status);
          expect(mine, `${key} / ${side} is gone`).toEqual(await knock(call[side], newOpaqueId("call"), ask));
        }
      }
    }
  }
}, 120_000);

it("no other read shows the call or its friendship after 49 hours", async () => {
  const call = await make("ended");
  const paths = ["/v1/friendships", "/v1/friend-requests", "/v1/talk-requests", "/v1/me/profile", "/v1/me/call-settings", "/v1/me/practice",
    `/v1/profiles/${call.callee.accountId}`, `/v1/friendships/${call.friendshipId}/messages`, `/v1/friendships/${call.friendshipId}/call-consent`];
  const shown = async () => (await Promise.all(paths.map(async (path) => {
    const { statusCode, body } = await people.send("GET", path, call.caller);
    return { path, statusCode, names: body.includes(call.id) || body.includes(call.friendshipId) };
  })));
  expect((await shown()).some(({ names }) => names)).toBe(true);
  await people.block(call.callee, call.caller);
  await age(call, 49);
  await advanceLine(suite.pool);
  expect((await shown()).filter(({ names }) => names)).toEqual([]);
});

it("reached what it compares", () => { process.stderr.write(`SEEN ${JSON.stringify(seen)}\n`); expect(seen.compared).toBeGreaterThan(500); });

// A look at the waiting: the same door for an old call and for an id that never was, turn by turn.
it("time of a refusal", async () => {
  const call = await make("ended");
  await people.block(call.callee, call.caller);
  await age(call, 49);
  await advanceLine(suite.pool);
  const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;
  for (const ask of [asks[0]!, asks[3]!, asks[8]!]) {
    const times: Record<string, number[]> = { old: [], never: [] };
    for (let turn = 0; turn < 300; turn++) {
      for (const [name, id] of [["old", call.id], ["never", newOpaqueId("call")]] as const) {
        const started = performance.now();
        await knock(call.caller, id, ask);
        times[name]!.push(performance.now() - started);
      }
    }
    process.stderr.write(`TIME ${ask[0]}: old ${middle(times.old!).toFixed(3)} ms, never ${middle(times.never!).toFixed(3)} ms\n`);
  }
});
