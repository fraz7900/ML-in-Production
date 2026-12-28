// Repeats the timing look of the token door: old call, id that never was, and an old call whose row is then deleted.
// The order inside a turn rotates; two halves are printed apart to show whether the difference is stable.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { advanceLine } from "@src/safety/erase/line.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const TURNS = 3000;
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;

beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });

const quantile = (list: number[], q: number) => [...list].sort((a, b) => a - b)[Math.floor(list.length * q)]!.toFixed(3);

it.each(["token", "read", "action"] as const)("%s door: the time of a 404", async (route) => {
  const old = await people.friendCall("accepted");
  const gone = await people.friendCall("accepted");
  for (const call of [old, gone]) {
    expect((await people.action(call.caller, call.id, "end")).statusCode).toBe(200);
    await suite.pool.query("UPDATE friendships SET removed_at = now() - interval '49 hours' WHERE id = $1", [call.friendshipId]);
  }
  await advanceLine(suite.pool);
  await suite.pool.query("DELETE FROM call_participants WHERE call_id = $1", [gone.id]);
  await suite.pool.query("DELETE FROM calls WHERE id = $1", [gone.id]);
  const ids = { old: old.id, erased: gone.id, never: newOpaqueId("call") };
  const names = Object.keys(ids) as Array<keyof typeof ids>;
  const times = { old: [] as number[], erased: [] as number[], never: [] as number[] };
  for (let turn = 0; turn < TURNS; turn++) {
    for (let step = 0; step < names.length; step++) {
      const name = names[(turn + step) % names.length]!;
      const started = performance.now();
      const reply = await (route === "token" ? people.send("POST", `/v1/calls/${ids[name]}/token`, old.caller)
        : route === "read" ? people.send("GET", `/v1/calls/${ids[name]}`, old.caller)
        : people.action(old.caller, ids[name], "end"));
      times[name].push(performance.now() - started);
      if (reply.statusCode !== 404) throw new Error(`${name}: ${reply.statusCode} ${reply.body}`);
    }
  }
  for (const [half, from, to] of [["first", 0, TURNS / 2], ["second", TURNS / 2, TURNS]] as const) {
    for (const name of names) {
      const part = times[name].slice(from, to);
      process.stderr.write(`TIME ${route} ${half} half ${name}: p25 ${quantile(part, 0.25)} median ${quantile(part, 0.5)} p75 ${quantile(part, 0.75)} ms\n`);
    }
  }
}, 120_000);
