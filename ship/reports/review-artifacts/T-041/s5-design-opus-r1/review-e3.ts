// REVIEW SCRIPT E3 (T-048 closing with a held call row, inside the real 5 s budget helper), E5 (what the loop stores and how long it takes).
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { createAppPool } from "./app.js";
import { endLiveCall } from "./calls/end.js";
import { listMustEnd, mustEndPass } from "./calls/must-end.js";
import type { CallRow } from "./calls/routes.js";
import { one } from "./db.js";
import { change } from "./delivery.js";
import { createWorld } from "./join-fixtures.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase } from "./test-db.js";
import { seedPracticeCall } from "./test-practice-call.js";

const out = (line: string) => process.stdout.write(`${line}\n`);
const suite = await isolatedDatabase();
const { pool } = suite;
const slow: Media = { probe: async () => null, open: async () => "RM_x", occupied: async () => false, rooms: async () => [], participants: async () => [],
  remove: async () => undefined, close: async () => { await sleep(4_000); throw new Error("LiveKit silent"); } };
const events: string[] = [];
const services = { pool, config: suite.config, media: slow, warnRoomCleanup: () => undefined,
  delivery: { event: async (_: string[], body: object) => { events.push(JSON.stringify(body)); }, standard: () => undefined } } as never;
const account = async () => {
  const id = `acct_${randomUUID().replaceAll("-", "")}`;
  await pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1,$2,'2026-12-16',true)", [id, `r_${randomUUID().slice(0, 12)}`]);
  return id;
};
const row = async (id: string) => (await pool.query("SELECT kind, state, end_kind FROM calls WHERE id = $1", [id])).rows[0];

try {
  // ---- E3: the closing transaction of T-048 3.4 (keys, sessions, account), then the call part with the savepoint of S5 section 5.
  out("=== E3 closing an account while the call row is held (hold 8 s, budget 5 s, savepoint with lock_timeout 2 s)");
  const w = await createWorld(pool);
  const holder = createAppPool(suite.config.DATABASE_URL, 1, "review_holder");
  const h = await holder.connect();
  await h.query("BEGIN");
  await h.query("SELECT id FROM calls WHERE id = $1 FOR NO KEY UPDATE", [w.id]); // what cleanRoom holds
  const t0 = Date.now();
  let seen = "";
  const result = await change(pool, async (db, deliver) => {
    await db.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [w.caller]);
    await db.query("DELETE FROM sessions WHERE account_id = $1", [w.caller]);
    await db.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [w.caller]); // 'closed' needs 029
    await db.query("SAVEPOINT call_part");
    try {
      await db.query("SET LOCAL lock_timeout = 2000");
      seen = (await db.query("SELECT current_setting('lock_timeout') AS t")).rows[0].t;
      const call = await one<CallRow>(db, "SELECT * FROM calls WHERE id = $1 AND state IN ('ringing','accepted') FOR UPDATE", [w.id]);
      if (call) await endLiveCall(db, deliver, services, call, new Date(), { cause: "hangup", by: w.caller, closeRoom: "later" });
    } catch (error) {
      out(`  the call part failed after ${((Date.now() - t0) / 1000).toFixed(1)} s with: ${(error as Error).constructor.name} ${(error as { status?: number }).status ?? ""} code=${(error as { code?: string }).code}`);
      await db.query("ROLLBACK TO SAVEPOINT call_part");
    }
    return "closed";
  }, 5_000).catch((error: Error & { status?: number }) => `FAILED ${error.status ?? ""} ${error.message}`);
  out(`  lock_timeout in force at the statement after SET LOCAL 2000: ${seen}`);
  out(`  closing: ${result} after ${((Date.now() - t0) / 1000).toFixed(1)} s; account status: ${(await one<{ status: string }>(pool, "SELECT status FROM accounts WHERE id = $1", [w.caller]))!.status}`);
  await h.query("ROLLBACK"); h.release(); await holder.end();
  await pool.query("UPDATE calls SET state = 'ended' WHERE id = $1", [w.id]);

  // ---- E5a: the kind row of section 2: stored end_kind of an "open" call that the loop ends
  out("=== E5a an 'open' call and a switched-off practice call, ended by the loop");
  const people = await Promise.all(Array.from({ length: 4 }, account));
  const open = await seedPracticeCall(pool, people[0]!, people[1]!, { kind: "open" });
  const off = await seedPracticeCall(pool, people[2]!, people[3]!);
  events.length = 0;
  let t = Date.now();
  await mustEndPass(services, (id, error) => out(`  loop error ${id} ${String(error)}`));
  out(`  open: ${JSON.stringify(await row(open.callId))}  practice, switch off: ${JSON.stringify(await row(off.callId))}; pass took ${((Date.now() - t) / 1000).toFixed(1)} s (LiveKit silent)`);

  // ---- E5b: a call past its time: expireCall in step 1 queues the clean-up "now" although the loop says "later"
  out("=== E5b a restricted practice call whose planned end has passed, LiveKit silent");
  await pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  const [p, q] = await Promise.all([account(), account()]);
  const due = await seedPracticeCall(pool, p, q, { createdAt: new Date(Date.now() - 120_000), acceptedAt: new Date(Date.now() - 90_000), plannedEndAt: new Date(Date.now() - 500) });
  await pool.query("INSERT INTO call_kind_restrictions VALUES ($1,'practice',NULL)", [p]);
  t = Date.now();
  await mustEndPass(services);
  out(`  ${JSON.stringify(await row(due.callId))}; pass took ${((Date.now() - t) / 1000).toFixed(1)} s`);

  // ---- E5c: both people blocked each other
  out("=== E5c a ringing friend call, both directions blocked");
  const r = await createWorld(pool, "ringing");
  await pool.query("INSERT INTO blocks VALUES ($1,$2),($2,$1)", [r.caller, r.callee]);
  out(`  rows of the list for this one call: ${(await listMustEnd(pool, r.id)).length} (by: ${(await listMustEnd(pool, r.id)).map((m) => (m.by === r.caller ? "caller" : "callee")).join(", ")})`);
  // ---- E5d: 25 calls whose row is held stand before a 26th
  out("=== E5d what the blocks table records about time");
  out(`  columns of blocks: ${(await pool.query("SELECT string_agg(attname, ', ') AS c FROM pg_attribute WHERE attrelid = 'blocks'::regclass AND attnum > 0")).rows[0].c}`);
} finally {
  await suite.close();
}
