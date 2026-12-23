// REVIEW SCRIPT E1/E2: a held call row and a block. Usage: tsx review-e1.ts
// The holder is the real cleanRoom (retryRoomCleanup) repairing a stale room of a LIVE call, with LiveKit answers that a gate delays.
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

import { newOpaqueId } from "@yaarian/shared";

import { buildApp, createAppPool } from "./app.js";
import { mustEndPass } from "./calls/must-end.js";
import { retryRoomCleanup, type Media } from "./rooms/media.js";
import { isolatedDatabase } from "./test-db.js";
import { PairLockScenario, type User } from "./pair-lock-harness.js";

const out = (line: string) => process.stdout.write(`${line}\n`);
const suite = await isolatedDatabase();
let gate: Promise<void> = Promise.resolve();
const rooms = new Map<string, { nonce: string; sid: string }>();
const media: Media = {
  probe: async (id) => { await gate; return rooms.get(id) ?? null; },
  open: async (id, nonce) => { const sid = `RM_${randomUUID()}`; rooms.set(id, { nonce, sid }); return sid; },
  occupied: async () => true, close: async (id) => { rooms.delete(id); }, rooms: async () => [], participants: async () => [], remove: async () => undefined,
};
const s = new PairLockScenario(suite, {}, media);
const one = async (sql: string, args: unknown[]) => (await suite.pool.query(sql, args)).rows[0];

async function liveCall(a: User, b: User) {
  const id = await s.callEnabled(a, b);
  const ring = await s.send(s.role("setup"), "POST", "/v1/calls", a, { friendshipId: id });
  const callId = (ring.json() as { id: string }).id;
  const acc = await s.send(s.role("setup"), "POST", `/v1/calls/${callId}/actions`, b, { callId, action: "accept" });
  if (acc.statusCode !== 200) throw new Error(`accept ${acc.statusCode}`);
  return { id, callId };
}

// Starts the real repair of a stale room and holds it for `ms` (as slow LiveKit answers do).
async function holdByRepair(callId: string, ms: number) {
  const sid = `RM_${randomUUID()}`;
  rooms.set(callId, { nonce: newOpaqueId("room"), sid });
  await suite.pool.query("INSERT INTO room_cleanup (call_id, stale_sid) VALUES ($1,$2)", [callId, sid]);
  let open!: () => void;
  gate = new Promise<void>((resolve) => { open = resolve; });
  const pool = createAppPool(suite.config.DATABASE_URL, 1, "review_cleanup");
  const done = retryRoomCleanup({ pool, media, config: suite.config, warnRoomCleanup: () => undefined }).finally(() => pool.end());
  await sleep(150);
  const timer = setTimeout(open, ms);
  return { done: async () => { await done; clearTimeout(timer); gate = Promise.resolve(); } };
}

async function scenario(title: string, holdMs: number, queued: "none" | "end" | "token") {
  out(`\n=== ${title}`);
  const [a, b] = await s.users(2) as [User, User];
  const { id, callId } = await liveCall(a, b);
  const t0 = Date.now();
  const at = () => `${((Date.now() - t0) / 1000).toFixed(1)} s`;
  const hold = await holdByRepair(callId, holdMs);
  let first: Promise<unknown> | undefined;
  if (queued !== "none") {
    // The OTHER person (a) asks for something that locks the live call: lockCall takes A, P shared, then waits for the row.
    first = s.send(s.role("other"), "POST", queued === "end" ? `/v1/calls/${callId}/actions` : `/v1/calls/${callId}/token`, a,
      queued === "end" ? { callId, action: "end" } : undefined).then((r) => out(`${at()} a's ${queued}: ${r.statusCode} ${r.body.slice(0, 60)}`));
    await sleep(200);
  }
  const reply = await s.send(s.role("blocker"), "POST", "/v1/blocks", b, { accountId: a.accountId });
  out(`${at()} block, first try: ${reply.statusCode} ${reply.body}`);
  const stored = await one("SELECT count(*)::int AS n FROM blocks WHERE blocker = $1 AND target = $2", [b.accountId, a.accountId]);
  const state = await one("SELECT state FROM calls WHERE id = $1", [callId]);
  out(`${at()} block row stored: ${stored.n}; call state: ${state.state}`);
  if (queued === "none") {
    const view = async (label: string, method: "GET" | "POST", url: string, body?: object) => {
      const r = await s.send(s.role("other"), method, url, a, body);
      out(`${at()} other person ${label}: ${r.statusCode} ${r.body.slice(0, 90)}`);
    };
    await view("GET call", "GET", `/v1/calls/${callId}`);
    await view("friend list", "GET", "/v1/friendships");
    await view("token", "POST", `/v1/calls/${callId}/token`);
  }
  const again = await s.send(s.role("blocker"), "POST", "/v1/blocks", b, { accountId: a.accountId });
  out(`${at()} block, second try: ${again.statusCode}; call state: ${(await one("SELECT state FROM calls WHERE id = $1", [callId])).state}`);
  await hold.done();
  await first;
  const services = { pool: suite.pool, config: suite.config, media, warnRoomCleanup: () => undefined,
    delivery: { event: async () => undefined } } as never;
  await mustEndPass(services, (_id, error) => out(`loop error ${String(error)}`));
  out(`${at()} after the hold and one loop pass: ${(await one("SELECT state FROM calls WHERE id = $1", [callId])).state}; friendship ${id ? "removed" : ""} ${
    (await one("SELECT removed_at IS NOT NULL AS r FROM friendships WHERE id = $1", [id])).r}`);
}

try {
  void buildApp;
  await scenario("E1a prototype, row held 6 s, nobody else waits", 6_000, "none");
  await scenario("E1b prototype, row held 14 s, nobody else waits", 14_000, "none");
  await scenario("E2a prototype, row held 6 s, the other person's hang-up already waits for it", 6_000, "end");
  await scenario("E2b prototype, row held 14 s, the other person's hang-up already waits for it", 14_000, "end");
} finally {
  await s.finish();
  await suite.close();
}
