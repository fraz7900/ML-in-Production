// REVIEW SCRIPT E6: the maintenance pool with 3 connections. Healthy joins of unrelated calls beside the loops, with and without must-end.
// MUST_END=wait (design: lock_timeout 2 s), nowait (50 ms), off. HELD = calls whose row stays held for the whole run (a worst case, not a forecast).
import { setTimeout as sleep } from "node:timers/promises";

import { createAppPool } from "./app.js";
import { endLiveCall } from "./calls/end.js";
import { listMustEnd } from "./calls/must-end.js";
import { expireRingingCalls, lockCall } from "./calls/routes.js";
import { change } from "./delivery.js";
import { createWorld, insertJoin, type World } from "./join-fixtures.js";
import { processInboxEvent } from "./rooms/join-check.js";
import type { Media } from "./rooms/media.js";
import type { Services } from "./services.js";
import { isolatedDatabase } from "./test-db.js";

const mode = process.env.MUST_END ?? "wait";
const HELD = 5;
const RUN_MS = 24_000;
const suite = await isolatedDatabase();
const pool = createAppPool(suite.config.DATABASE_URL, 3, "review_maintenance");
const worlds = new Map<string, World>();
const media: Media = { probe: async () => null, open: async () => "RM_x", occupied: async () => true, close: async () => undefined,
  rooms: async (names) => { await sleep(300); return names.flatMap((n) => { const w = worlds.get(n); return w ? [{ name: n, sid: w.sid, metadata: w.nonce }] : []; }); },
  participants: async () => [], remove: async () => undefined };
const services = { pool, config: suite.config, media, warnRoomCleanup: () => undefined, rate: {}, delivery: { event: async () => undefined, standard: () => undefined, warnDropped: () => undefined } } as unknown as Services;
const errors = new Map<string, number>();
const note = (who: string) => (error: Error) => { const k = `${who}: ${error.message.slice(0, 60)}`; errors.set(k, (errors.get(k) ?? 0) + 1); };
let running = true;
const loop = async (everyMs: number, run: () => Promise<unknown>) => { while (running) { const t = Date.now(); await run(); await sleep(Math.max(0, everyMs - (Date.now() - t))); } };

try {
  const held: World[] = [];
  for (let i = 0; i < HELD; i++) { const w = await createWorld(suite.pool); held.push(w); await suite.pool.query("INSERT INTO blocks VALUES ($1,$2)", [w.caller, w.callee]); }
  const holder = createAppPool(suite.config.DATABASE_URL, 1, "review_holder");
  const h = await holder.connect();
  await h.query("BEGIN");
  await h.query("SELECT id FROM calls WHERE id = ANY($1) FOR NO KEY UPDATE", [held.map((w) => w.id)]);
  const joins: Array<{ ms: number; outcome: string }> = [];
  const tryLock = async (id: string, ms: number, act: boolean) => change(pool, async (db, deliver) => {
    await db.query(`SET LOCAL lock_timeout = ${ms}`);
    const locked = await lockCall(db, id, undefined, true);
    if (!locked || !act) return;
    const [still] = await listMustEnd(db, id);
    if (still) await endLiveCall(db, deliver, services, locked.call, locked.now, { cause: still.cause, by: still.by, closeRoom: "later" });
  });
  const loops = [
    // the maintenance pass: one connection inside a repair that waits for LiveKit
    loop(1_000, async () => { const c = await pool.connect().catch(note("maintenance pass")); if (c) { await c.query("SELECT 1"); await sleep(6_000); c.release(); } }),
    loop(1_000, () => expireRingingCalls(services).catch(note("ring sweep"))),
    // the 30-second loop, on held rows: 2 s each, one at a time
    loop(3_000, async () => { for (const w of held) if (running) await tryLock(w.id, 2_000, false).catch(note("occupancy")); }),
    ...(mode === "off" ? [] : [loop(3_000, async () => {
      for (const { id } of await listMustEnd(pool).catch((e: Error) => { note("must-end list")(e); return []; })) if (running) await tryLock(id, mode === "nowait" ? 50 : 2_000, true).catch(note("must-end"));
    })]),
    loop(700, async () => {
      const w = await createWorld(suite.pool);
      worlds.set(w.id, w);
      const join = await insertJoin(suite.pool, w);
      const t = Date.now();
      void processInboxEvent(services, join.id).then((o) => joins.push({ ms: Date.now() - t, outcome: o }), () => joins.push({ ms: Date.now() - t, outcome: "NOT DECIDED (person removed)" }));
    }),
  ];
  await sleep(RUN_MS);
  running = false;
  await Promise.all(loops);
  await sleep(5_500);
  const count = new Map<string, number>();
  for (const j of joins) count.set(j.outcome, (count.get(j.outcome) ?? 0) + 1);
  const ms = joins.map((j) => j.ms).sort((x, y) => x - y);
  process.stdout.write(`must-end ${mode}: joins ${JSON.stringify(Object.fromEntries(count))}; time median ${ms[Math.floor(ms.length / 2)]} ms, longest ${ms.at(-1)} ms; other failures ${JSON.stringify(Object.fromEntries(errors))}\n`);
  await h.query("ROLLBACK"); h.release(); await holder.end();
} finally {
  await pool.end();
  await suite.close();
}
