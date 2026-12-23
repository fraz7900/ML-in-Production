// REVIEW SCRIPT E10: the clean-up of a call that still RINGS. A join event for a ringing call queues it (join-check.ts, live.state !== "accepted").
// Is its row held, and does the 4-second rule of the stale-room repair apply?
import { setTimeout as sleep } from "node:timers/promises";

import { createAppPool } from "./app.js";
import { createWorld, insertJoin } from "./join-fixtures.js";
import { fakeLiveKit } from "./review-fake-livekit.js";
import { processInboxEvent } from "./rooms/join-check.js";
import { liveKitMedia, retryRoomCleanup } from "./rooms/media.js";
import type { Services } from "./services.js";
import { isolatedDatabase } from "./test-db.js";

const suite = await isolatedDatabase();
const delay = { ms: 0 };
const liveKit = await fakeLiveKit(delay);
const config = { ...suite.config, LIVEKIT_URL: liveKit.url };
const pool = createAppPool(suite.config.DATABASE_URL, 2, "review_ringing");
const services = { pool, config, media: liveKitMedia(config), warnRoomCleanup: () => undefined, rate: {},
  delivery: { event: async () => undefined, standard: () => undefined, warnDropped: () => undefined } } as unknown as Services;
try {
  const w = await createWorld(suite.pool, "ringing");
  liveKit.rooms.set(w.id, { sid: w.sid, metadata: w.nonce });
  delay.ms = 1_900;
  const join = await insertJoin(suite.pool, w);
  const checked = processInboxEvent(services, join.id).catch((e: Error) => e.message);
  let since: number | undefined;
  let held = 0;
  for (let i = 0; i < 400; i++) {
    const free = (await suite.pool.query("SELECT state FROM calls WHERE id = $1 FOR UPDATE SKIP LOCKED", [w.id])).rowCount === 1;
    if (!free) { since ??= Date.now(); held = Date.now() - since; } else if (since && held > 1_000) break;
    await sleep(40);
  }
  const state = (await suite.pool.query("SELECT state FROM calls WHERE id = $1", [w.id])).rows[0].state as string;
  process.stdout.write(`call state ${state}; the row was held for ${(held / 1000).toFixed(1)} s by its clean-up; requests: ${liveKit.requests.map((r) => r.method).join(", ")}; join: ${await checked}\n`);
  void retryRoomCleanup;
} finally {
  await sleep(2_500);
  liveKit.close();
  await pool.end();
  await suite.close();
}
