// Point 4: the time of a 404 at the three calls routes, for an old call, an erased call and TWO ids that never were (the noise).
// Each turn asks every cell once, in a new random order. Differences are taken inside a turn, so a busy moment hits all four.
import { writeFileSync } from "node:fs";
import { cpus, loadavg } from "node:os";

import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { eraseCallStep } from "@src/safety/erase/call-step.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const RUN_MS = Number(process.env.RUN_MS ?? 40_000);
const DOORS = (process.env.DOORS ?? "read,token,action").split(",");
const VIEWERS = (process.env.VIEWERS ?? "caller,callee,stranger").split(",") as Array<"caller" | "callee" | "stranger">;
const KINDS = ["old", "erased", "never1", "never2"] as const;
const WARM_TURNS = 30;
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

const quantile = (list: number[], q: number) => [...list].sort((a, b) => a - b)[Math.floor(list.length * q)]!;
const shuffled = <T,>(list: readonly T[]): T[] => list.map((item) => [Math.random(), item] as const).sort((a, b) => a[0] - b[0]).map(([, item]) => item);

it("the time of a 404", async () => {
  // Both calls belong to one pair, so that the same person asks for all four ids.
  const old = await people.friendCall("accepted");
  expect((await people.action(old.caller, old.id, "end")).statusCode).toBe(200);
  const erasedId = newOpaqueId("call"), keptId = old.id;
  await suite.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
    SELECT $1, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at FROM calls WHERE id = $2`, [erasedId, keptId]);
  await suite.pool.query("UPDATE friendships SET removed_at = now() - interval '49 hours' WHERE id = $1", [old.friendshipId]);
  await suite.pool.query("UPDATE erase_line SET line = now() - interval '48 hours'");
  // The step takes the call to be erased only: the other one waits for its room meanwhile.
  await suite.pool.query("INSERT INTO room_cleanup (call_id, retry_at) VALUES ($1, now() + interval '1 day') ON CONFLICT (call_id) DO NOTHING", [keptId]);
  expect(await eraseCallStep(suite.pool, old.friendshipId!)).toEqual({ status: "deleted_batch", deleted: 1 });
  await suite.pool.query("DELETE FROM room_cleanup WHERE call_id = $1", [keptId]);
  expect((await suite.pool.query("SELECT id FROM calls")).rows).toEqual([{ id: keptId }]);
  const ids = { old: keptId, erased: erasedId, never1: newOpaqueId("call"), never2: newOpaqueId("call") };
  const who = { caller: old.caller, callee: old.callee, stranger: await people.person() };
  await suite.pool.query("ANALYZE");
  const cells = DOORS.flatMap((door) => VIEWERS.flatMap((viewer) => KINDS.map((kind) => ({ door, viewer, kind }))));
  const turns: Array<Record<string, number>> = [];
  const load = [loadavg()[0]!.toFixed(1)];
  const began = performance.now();
  for (let turn = 0; performance.now() - began < RUN_MS; turn++) {
    const times: Record<string, number> = {};
    for (const { door, viewer, kind } of shuffled(cells)) {
      const id = ids[kind], by = who[viewer];
      const started = performance.now();
      const reply = door === "read" ? await people.send("GET", `/v1/calls/${id}`, by)
        : door === "token" ? await people.send("POST", `/v1/calls/${id}/token`, by) : await people.action(by, id, "end");
      times[`${door} ${viewer} ${kind}`] = performance.now() - started;
      if (reply.statusCode !== 404) throw new Error(`${door} ${viewer} ${kind}: ${reply.statusCode}`);
    }
    if (turn >= WARM_TURNS) turns.push(times);
  }
  load.push(loadavg()[0]!.toFixed(1));
  const out = [`FAULT ${process.env.FAULT ?? "none"} | ${turns.length} turns in ${Math.round(performance.now() - began)} ms | load ${load.join(" to ")} on ${cpus().length} processors`,
    "door viewer | median ms old erased never1 never2 | median difference inside a turn, first half / second half / share of turns above 0"];
  const half = Math.floor(turns.length / 2);
  const compare = (cell: string, a: string, b: string) => {
    const all = turns.map((turn) => turn[`${cell} ${a}`]! - turn[`${cell} ${b}`]!);
    return `${a}-${b} ${quantile(all.slice(0, half), 0.5).toFixed(3)} / ${quantile(all.slice(half), 0.5).toFixed(3)} / ${Math.round(all.filter((one) => one > 0).length * 100 / all.length)} %`;
  };
  for (const door of DOORS) for (const viewer of VIEWERS) {
    const cell = `${door} ${viewer}`;
    out.push(`${cell} | ${KINDS.map((kind) => quantile(turns.map((turn) => turn[`${cell} ${kind}`]!), 0.5).toFixed(2)).join(" ")} | ${[
      compare(cell, "never1", "never2"), compare(cell, "erased", "never1"), compare(cell, "old", "never1"), compare(cell, "old", "erased")].join(" | ")}`);
  }
  writeFileSync(new URL(`time-${process.env.OUT ?? "head"}.txt`, import.meta.url), `${out.join("\n")}\n`);
  process.stderr.write(`${out.join("\n")}\n`);
}, 200_000);
