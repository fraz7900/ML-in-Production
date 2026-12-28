// PR #110 Opus second review (F-T-019-1521): R10 retention lifecycle that no committed test covers.
// Copy to projects/yaarian/services/backend/src/ at b4dc73b and run `npx vitest run src/pr110-opus-r10-probe.test.ts`
// (no database needed). Passes at b4dc73b. Each of these in-place mutants of rooms/join-check.ts fails it while the
// whole committed suite still passes: M14 (retry never reschedules), M15 (no room_cleanup_stuck from an entry),
// M16 (fixed 1 s backoff), M17 (a duplicate retain raises a second admission alert).
import type { Pool } from "pg";
import { afterEach, expect, it, vi } from "vitest";

import { readConfig } from "./config.js";
import { drainDetached, joinChecker } from "./rooms/join-check.js";
import { joinClock } from "./rooms/join-phases.js";
import type { Services } from "./services.js";

type Timer = { at: number; wake: () => void };
let time = 0;
const timers = new Set<Timer>();
vi.spyOn(joinClock, "now").mockImplementation(() => time);
vi.spyOn(joinClock, "schedule").mockImplementation((delay, wake) => {
  const timer = { at: time + delay, wake };
  timers.add(timer);
  return () => { timers.delete(timer); };
});
afterEach(() => { timers.clear(); time = 0; });

const flush = async () => { for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
async function fireNext() {
  const next = [...timers].sort((a, b) => a.at - b.at)[0]!;
  time = next.at;
  timers.delete(next);
  next.wake();
  await flush();
}
const target = (id: string) => ({ id, roomName: "R", roomSid: "RM_1", identity: "u", participantSid: "PA_1" });

function world(deployEnv: "test" | "production") {
  let dbUp = false;
  const statements: string[] = [];
  const pool = { async connect() {
    if (!dbUp) throw new Error("db down");
    return { async query(sql: string) { statements.push(sql.split(/\s+/).slice(0, 3).join(" ")); return { rows: [] }; },
      release() {} };
  } } as unknown as Pool;
  let roomsCalls = 0;
  let stuck = 0;
  const config = { ...readConfig({ DEPLOY_ENV: "test" }), DEPLOY_ENV: deployEnv, ROOM_CLEANUP_ALERT_ATTEMPTS: 3,
    ROOM_CLEANUP_ALERT_AGE_SECONDS: 3600 };
  const svc = { pool, config, media: { rooms: async () => { roomsCalls++; throw new Error("down"); } },
    warnRoomCleanup() { stuck++; } } as unknown as Services;
  const alerts: number[] = [];
  const retries = joinChecker(svc).createRemovalRetries((count) => alerts.push(count));
  return { svc, retries, alerts, statements, up: () => { dbUp = true; }, rooms: () => roomsCalls, stuck: () => stuck };
}

it("production close: no drain, timers cleared, one count alert; drainDetached rejected", async () => {
  const w = world("production");
  await w.retries.failClosed(target("e1"));
  await w.retries.failClosed(target("e2"));
  await w.retries.failClosed(target("e1"));
  expect(w.alerts).toEqual([1, 1]);
  expect(timers.size).toBe(2);
  const before = w.rooms();
  await w.retries.close();
  expect(w.rooms()).toBe(before);
  expect(timers.size).toBe(0);
  expect(w.alerts).toEqual([1, 1, 2]);
  await expect(drainDetached(w.svc)).rejects.toThrow(/DEPLOY_ENV=test/);
});

it("entry backoff grows, raises room_cleanup_stuck once, and leaves only on a committed U", async () => {
  const w = world("test");
  await w.retries.failClosed(target("e1"));
  const gaps: number[] = [];
  for (let attempt = 0; attempt < 5; attempt++) {
    gaps.push([...timers][0]!.at - time);
    await fireNext();
  }
  expect(gaps).toEqual([1000, 2000, 3000, 4000, 5000]);
  expect(w.stuck()).toBe(1);
  expect(timers.size).toBe(1);
  w.up();
  await fireNext();
  expect(w.statements.some((s) => s.startsWith("INSERT INTO livekit_inbox"))).toBe(true);
  expect(timers.size).toBe(0);
  expect(w.alerts).toEqual([1]);
  await w.retries.close();
  expect(w.alerts).toEqual([1]);
});
