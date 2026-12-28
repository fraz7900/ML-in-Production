// Point 4, without a clock: the statements that each route sends for an old call, an erased call and an id that never was. The same
// list means the same number of round trips. Then what the one statement that reads the call costs inside PostgreSQL.
import { writeFileSync } from "node:fs";

import { newOpaqueId } from "@yaarian/shared";
import pg from "pg";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { eraseCallStep } from "@src/safety/erase/call-step.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const RUNS = 200;
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });

it("statements", async () => {
  const people = callPeople(app, suite.pool);
  const old = await people.friendCall("accepted"), gone = await people.friendCall("accepted");
  for (const call of [old, gone]) {
    await people.action(call.caller, call.id, "end");
    await suite.pool.query("UPDATE friendships SET removed_at = now() - interval '49 hours' WHERE id = $1", [call.friendshipId]);
  }
  await suite.pool.query("UPDATE erase_line SET line = now() - interval '48 hours'");
  expect((await eraseCallStep(suite.pool, gone.friendshipId!)).status).toBe("deleted_batch");
  const never = newOpaqueId("call"), stranger = await people.person();
  const sent: Array<{ text: string; values: unknown[] }> = [];
  const real = pg.Client.prototype.query;
  const spy = vi.spyOn(pg.Client.prototype, "query").mockImplementation(function (this: pg.Client, ...args: unknown[]) {
    const first = args[0] as string | { text?: string; values?: unknown[] };
    const text = typeof first === "string" ? first : first.text ?? "?";
    const values = Array.isArray(args[1]) ? args[1] : typeof first === "string" ? [] : first.values ?? [];
    sent.push({ text: text.replaceAll(/\s+/g, " ").trim(), values });
    return (real as (...all: unknown[]) => unknown).apply(this, args);
  } as never);
  const out: string[] = [];
  const reads = new Map<string, { text: string; values: unknown[] }>();
  let differ = 0;
  for (const door of ["read", "token", "end"] as const) for (const viewer of ["caller", "callee", "stranger"] as const) {
    const lists: Record<string, string> = {};
    for (const [kind, id, of] of [["old", old.id, old], ["erased", gone.id, gone], ["never", never, old]] as const) {
      const by = viewer === "stranger" ? stranger : of[viewer];
      sent.length = 0;
      const reply = door === "read" ? await people.send("GET", `/v1/calls/${id}`, by)
        : door === "token" ? await people.send("POST", `/v1/calls/${id}/token`, by) : await people.action(by, id, "end");
      expect(reply.statusCode).toBe(404);
      lists[kind] = sent.map(({ text }) => text).join(" ;; ");
      reads.set(`${door} ${viewer} ${kind}`, { ...sent.find(({ text }) => /FROM calls c WHERE c\.id = \$1/.test(text) && / known/.test(text)) ?? { text: "", values: [] } });
      out.push(`${door} ${viewer} ${kind}: ${sent.length} statements: ${sent.map(({ text }) => text.slice(0, 40)).join(" ;; ")}`);
    }
    const same = lists.old === lists.never && lists.erased === lists.never;
    if (!same) differ++;
    out.push(`  => ${same ? "THE SAME LIST" : "NOT THE SAME LIST"}`);
  }
  spy.mockRestore();
  // The time of the call's own statement as PostgreSQL gives it, in turns: planning plus execution.
  for (const door of ["read", "token", "end"] as const) {
    const db = await suite.pool.connect();
    try {
      const times: Record<string, number[]> = { old: [], erased: [], never: [] };
      for (let run = 0; run < RUNS; run++) {
        const kinds = run % 2 ? ["old", "erased", "never"] : ["never", "erased", "old"];
        for (const kind of kinds) {
          const { text, values } = reads.get(`${door} caller ${kind}`)!;
          if (!text) continue;
          const { rows } = await db.query<{ "QUERY PLAN": Array<Record<string, number>> }>(`EXPLAIN (ANALYZE, FORMAT JSON) ${text}`, values);
          const plan = rows[0]!["QUERY PLAN"][0]!;
          times[kind]!.push(plan["Planning Time"]! + plan["Execution Time"]!);
        }
      }
      out.push(`${door} caller, PostgreSQL's own ms, median: ${Object.entries(times).map(([kind, list]) =>
        `${kind} ${list.length ? [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!.toFixed(3) : "no such statement"}`).join(", ")}`);
    } finally { db.release(); }
  }
  out.push(`lists that differ: ${differ} of 9`);
  writeFileSync(new URL(`statements-${process.env.FAULT ?? "head"}.txt`, import.meta.url), `${out.join("\n")}\n`);
}, 120_000);
