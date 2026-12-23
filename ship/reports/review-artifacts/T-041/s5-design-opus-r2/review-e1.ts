// REVIEW SCRIPT E1, revision 2: the block with SKIP LOCKED, the row held by the real repair through the real LiveKit client, answers of 1.9 s.
// RULE=off runs without the 4-second rule.
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { newOpaqueId } from "@yaarian/shared";

import { createAppPool } from "./app.js";
import { mustEndPass } from "./calls/must-end.js";
import { fakeLiveKit } from "./review-fake-livekit.js";
import { liveKitMedia, retryRoomCleanup } from "./rooms/media.js";
import { isolatedDatabase } from "./test-db.js";
import { PairLockScenario, type User } from "./pair-lock-harness.js";

const out = (line: string) => process.stdout.write(`${line}\n`);
const suite = await isolatedDatabase();
const delay = { ms: 0 };
const liveKit = await fakeLiveKit(delay);
const config = { ...suite.config, LIVEKIT_URL: liveKit.url };
const media = liveKitMedia(config);
const s = new PairLockScenario(suite, { LIVEKIT_URL: liveKit.url }, media);
const one = async (sql: string, args: unknown[]) => (await suite.pool.query(sql, args)).rows[0];
const services = { pool: suite.pool, config, media, warnRoomCleanup: () => undefined, delivery: { event: async () => undefined } } as never;

async function scenario(title: string, queued: boolean) {
  delay.ms = 0;
  const [a, b] = await s.users(2) as [User, User];
  const id = await s.callEnabled(a, b);
  const callId = ((await s.send(s.role("setup"), "POST", "/v1/calls", a, { friendshipId: id })).json() as { id: string }).id;
  const accepted = await s.send(s.role("setup"), "POST", `/v1/calls/${callId}/actions`, b, { callId, action: "accept" });
  if (accepted.statusCode !== 200) throw new Error(`accept ${accepted.statusCode}`);
  const sid = `RM_${randomUUID()}`;
  liveKit.rooms.set(callId, { sid, metadata: newOpaqueId("room") });
  // Only this call may be repaired: a record left by the case before would be taken first. Two participants, so all five requests happen.
  await suite.pool.query("DELETE FROM room_cleanup");
  await suite.pool.query("INSERT INTO call_participants VALUES ($1,$2,$3),($1,$4,$5)", [callId, a.accountId, newOpaqueId("cp"), b.accountId, newOpaqueId("cp")]);
  await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1,$2)", [callId, sid]);
  delay.ms = 1_900;
  out(`\n=== ${title}; 4-second rule ${process.env.RULE === "off" ? "OFF" : "on"}`);
  const t0 = Date.now();
  const at = () => `${((Date.now() - t0) / 1000).toFixed(1)} s`;
  const pool = createAppPool(suite.config.DATABASE_URL, 1, "review_cleanup");
  const repair = retryRoomCleanup({ pool, media, config, warnRoomCleanup: () => undefined }).then(() => out(`${at()} the repair has let the row go`)).finally(() => pool.end());
  await sleep(150);
  // The pause point must be reached: the row is really held.
  const heldNow = !(await suite.pool.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE SKIP LOCKED", [callId])).rowCount;
  if (!heldNow) throw new Error("the row is not held");
  const other = queued ? s.send(s.role("other"), "POST", `/v1/calls/${callId}/actions`, a, { callId, action: "end" })
    .then((r) => out(`${at()} the other person's hang-up: ${r.statusCode}`)) : undefined;
  if (queued) await sleep(200);
  const reply = await s.send(s.role("blocker"), "POST", "/v1/blocks", b, { accountId: a.accountId });
  const stored = await one("SELECT count(*)::int AS n FROM blocks WHERE blocker = $1 AND target = $2", [b.accountId, a.accountId]);
  out(`${at()} block: ${reply.statusCode}, stored: ${stored.n}, call: ${(await one("SELECT state FROM calls WHERE id = $1", [callId])).state}`);
  if (!queued) {
    const get = await s.send(s.role("other"), "GET", `/v1/calls/${callId}`, a);
    const token = await s.send(s.role("other"), "POST", `/v1/calls/${callId}/token`, a);
    out(`${at()} the other person meanwhile: GET ${(get.json() as { state: string }).state}, token ${token.statusCode}`);
    await mustEndPass(services, (_id, error) => out(`${at()} the loop, row held: ${(error as { code?: string }).code}`));
  }
  await repair;
  await other;
  await mustEndPass(services, (_id, error) => out(`${at()} loop error ${String(error)}`));
  out(`${at()} in the end: ${(await one("SELECT state FROM calls WHERE id = $1", [callId])).state}`);
}

try {
  await scenario("row held, nobody else waits", false);
  await scenario("row held, the other person's hang-up already waits", true);
} finally {
  delay.ms = 0;
  await s.finish();
  liveKit.close();
  await suite.close();
}
