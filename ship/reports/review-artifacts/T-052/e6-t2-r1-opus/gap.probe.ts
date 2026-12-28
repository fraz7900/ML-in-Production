// Q5: between any two statements of a request, over real connections, something else commits: the call and what hangs on it
// goes, or the line passes the end, or both. Every statement of every door is tried in turn. Nothing may answer 5xx because
// of it, no answer may be new, and nothing of the call may be left behind.
import { newOpaqueId } from "@yaarian/shared";
import { Client } from "pg";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import type { Media } from "@src/rooms/media.js";
import { callPeople, type Person, type TestCall } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
let side: Client;
let roomMissing = false;
const lines: string[] = [];
// Called before each statement of a watched request.
let watch: ((text: string) => Promise<void>) | undefined;

beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  const original = Client.prototype.query as (...args: unknown[]) => unknown;
  vi.spyOn(Client.prototype, "query").mockImplementation(function (this: Client, ...args: unknown[]) {
    const step = this === side ? undefined : watch;
    if (!step) return original.apply(this, args) as never;
    const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
    const last = args.at(-1);
    const run = step(text).then(() => original.apply(this, args));
    if (typeof last === "function") { run.catch(last as never); return undefined as never; }
    return run as never;
  });
  side = new Client({ connectionString: suite.config.DATABASE_URL });
  await side.connect();
  const probe: Media["probe"] = async (id) => roomMissing ? null : (await side.query<{ nonce: string; sid: string }>(
    "SELECT room_nonce AS nonce, room_sid AS sid FROM calls WHERE id = $1 AND room_nonce IS NOT NULL", [id])).rows[0] ?? null;
  app = buildApp({ ...suite, media: { ...idleMedia, probe, open: async () => newOpaqueId("sid") }, log: (line: string) => { lines.push(line); },
    config: { ...suite.config, FRIEND_CALLS_ENABLED: true, CALL_RING_TIMEOUT_SECONDS: 60 } } as Parameters<typeof buildApp>[0]);
  people = callPeople(app, suite.pool);
});
afterAll(async () => {
  watch = undefined;
  try { await app?.close(); } finally { await side?.end(); await suite?.close(); }
});
beforeEach(() => { watch = undefined; roomMissing = false; });

const back = () => side.query("UPDATE erase_line SET line = clock_timestamp() - interval '72 hours'");
const pass = (): Promise<unknown> => side.query("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
// What S5 will do for a call that is over: all in one transaction, and it waits for nobody.
const goes = (id: string) => side.query(`BEGIN; SET LOCAL lock_timeout = '40ms';
  DELETE FROM room_cleanup WHERE call_id = '${id}'; DELETE FROM room_provisioning WHERE call_id = '${id}';
  DELETE FROM call_participants WHERE call_id = '${id}'; DELETE FROM calls WHERE id = '${id}'; COMMIT`)
  .then(() => true, async () => { await side.query("ROLLBACK"); return false; });
const left = async (id: string) => (await side.query(`SELECT (SELECT count(*) FROM calls WHERE id = $1) + (SELECT count(*) FROM call_participants WHERE call_id = $1)
  + (SELECT count(*) FROM room_cleanup WHERE call_id = $1) + (SELECT count(*) FROM room_provisioning WHERE call_id = $1) AS n`, [id])).rows[0].n;

const knock = (door: string, by: Person, id: string) => door === "read" ? people.send("GET", `/v1/calls/${id}`, by)
  : door === "token" ? people.send("POST", `/v1/calls/${id}/token`, by) : people.action(by, id, door);

interface Case { name: string; door: string; state: "ringing" | "accepted" | "ended"; by: "caller" | "callee"; repair?: boolean; pairEnded: boolean }
const cases: Case[] = [
  { name: "read of an ended call", door: "read", state: "ended", by: "caller", pairEnded: true },
  { name: "repeated end", door: "end", state: "ended", by: "callee", pairEnded: true },
  { name: "accept of an ended call", door: "accept", state: "ended", by: "callee", pairEnded: true },
  { name: "token of an ended call", door: "token", state: "ended", by: "caller", pairEnded: true },
  { name: "end of a live call", door: "end", state: "accepted", by: "caller", pairEnded: false },
  { name: "accept of a ring, with its room", door: "accept", state: "ringing", by: "callee", pairEnded: false },
  { name: "token of a live call", door: "token", state: "accepted", by: "caller", pairEnded: false },
  { name: "token with a repair of the room", door: "token", state: "accepted", by: "callee", repair: true, pairEnded: false },
  { name: "a live call left over of an ended pair, token", door: "token", state: "accepted", by: "caller", pairEnded: true },
  { name: "a live call left over of an ended pair, end", door: "end", state: "accepted", by: "caller", pairEnded: true },
];

async function make({ state, pairEnded }: Case): Promise<TestCall> {
  const call = await people.friendCall(state === "ringing" ? "ringing" : "accepted");
  if (state === "ended") expect((await people.action(call.caller, call.id, "end")).statusCode).toBe(200);
  // 60 hours ago: known with the line at 72 hours, unknown with the line at 48.
  if (pairEnded) await side.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '60 hours' WHERE id = $1", [call.friendshipId]);
  return call;
}

it.each(cases)("$name", async (one) => {
  await back();
  roomMissing = false;
  const first = await make(one);
  let count = 0;
  roomMissing = one.repair ?? false;
  watch = async () => { count += 1; };
  const usual = await knock(one.door, first[one.by], first.id);
  watch = undefined;
  const seen: Record<string, number> = {};
  for (const what of ["the row goes", "the line passes", "both"] as const) {
    if (what !== "the row goes" && !one.pairEnded) continue;
    for (let at = 1; at <= count; at++) {
      await back();
      roomMissing = false;
      const call = await make(one);
      roomMissing = one.repair ?? false;
      let step = 0;
      let gone = false;
      let text = "";
      lines.length = 0;
      watch = async (statement) => {
        step += 1;
        if (step !== at) return;
        text = statement.replace(/\s+/g, " ").slice(0, 90);
        if (what !== "the row goes") await pass();
        if (what !== "the line passes") gone = await goes(call.id);
      };
      const reply = await knock(one.door, call[one.by], call.id);
      watch = undefined;
      const about = `${what} before statement ${at} of ${count}: ${text} (gone: ${gone}) -> ${reply.statusCode} ${reply.body}`;
      seen[`${what}, gone ${gone}: ${reply.statusCode}`] = (seen[`${what}, gone ${gone}: ${reply.statusCode}`] ?? 0) + 1;
      // A live call with its room being made: S5 never takes one (over, no provisioning). Then "try again" is allowed.
      const making = one.state === "ringing" && gone && reply.statusCode === 503;
      if (reply.statusCode !== usual.statusCode && !making) expect([reply.statusCode, reply.body], about).toEqual([404, '{"error":"not_found"}']);
      if (gone) expect(Number(await left(call.id)), `left behind, ${about}`).toBe(0);
      expect(lines.filter((line) => /"level":50/.test(line)), about).toEqual([]);
    }
  }
  process.stderr.write(`GAP ${one.name}: usual ${usual.statusCode}, ${count} statements, ${JSON.stringify(seen)}\n`);
  expect(count).toBeGreaterThan(3);
  expect(Object.keys(seen).some((key) => key.includes("gone true: 404"))).toBe(true);
}, 120_000);
