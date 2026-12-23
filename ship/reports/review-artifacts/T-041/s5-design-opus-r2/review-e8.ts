// REVIEW SCRIPT E8: can the loop starve? A blocked live call whose stale room is repaired again and again by the maintenance timer (1 s),
// beside the loop (3 s, 250 ms). LiveKit answers take DELAY ms. One call at a time in the schema; the block falls at a random moment.
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { createAppPool } from "./app.js";
import { mustEndPass } from "./calls/must-end.js";
import { createWorld } from "./join-fixtures.js";
import { fakeLiveKit } from "./review-fake-livekit.js";
import { liveKitMedia, retryRoomCleanup } from "./rooms/media.js";
import type { Services } from "./services.js";
import { isolatedDatabase } from "./test-db.js";

const DELAY = Number(process.env.DELAY ?? 1_900);
const RUN_MS = 55_000;
const suite = await isolatedDatabase();
const delay = { ms: DELAY };
const liveKit = await fakeLiveKit(delay);
const config = { ...suite.config, LIVEKIT_URL: liveKit.url };
const pool = createAppPool(suite.config.DATABASE_URL, 2, "review_loops");
const services = { pool, config, media: liveKitMedia(config), warnRoomCleanup: () => undefined,
  delivery: { event: async () => undefined, standard: () => undefined } } as unknown as Services;
const started = Date.now();
const results: string[] = [];
let longestHold = 0;
try {
  while (Date.now() - started < RUN_MS) {
    const w = await createWorld(suite.pool);
    const sid = `RM_${randomUUID()}`;
    liveKit.rooms.set(w.id, { sid, metadata: "stale" });
    await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1,$2)", [w.id, sid]);
    let busy: Promise<void> | undefined;
    let holds = 0;
    const repairTimer = setInterval(() => {
      if (busy) return;
      const t = Date.now();
      busy = retryRoomCleanup(services).catch(() => undefined).finally(() => { const ms = Date.now() - t; if (ms > 500) { holds += 1; longestHold = Math.max(longestHold, ms); } busy = undefined; });
    }, 1_000);
    await sleep(1_050 + Math.random() * 2_000); // the first repair has just taken the row
    await suite.pool.query("INSERT INTO blocks VALUES ($1,$2)", [w.caller, w.callee]);
    const blockedAt = Date.now();
    await sleep(Math.random() * 3_000); // the loop's own phase
    let skipped = 0;
    let loop: Promise<void> | undefined;
    const look = () => { loop ??= mustEndPass(services, () => { skipped += 1; }).catch(() => undefined).finally(() => { loop = undefined; }); };
    look();
    const loopTimer = setInterval(look, 3_000);
    let live = true;
    while (live && Date.now() - blockedAt < 45_000) {
      await sleep(50);
      live = (await suite.pool.query("SELECT 1 FROM calls WHERE id = $1 AND state = 'accepted'", [w.id])).rowCount === 1;
    }
    results.push(`${((Date.now() - blockedAt) / 1000).toFixed(1)} s${live ? " STILL LIVE" : ""} (repairs ${holds}, loop skipped ${skipped})`);
    clearInterval(repairTimer); clearInterval(loopTimer);
    await busy; await loop;
    await suite.pool.query("DELETE FROM room_cleanup");
  }
  process.stdout.write(`answers of ${DELAY} ms: longest hold ${(longestHold / 1000).toFixed(1)} s; blocked call stays live: ${results.join("; ")}\n`);
} finally {
  liveKit.close();
  await pool.end();
  await suite.close();
}
