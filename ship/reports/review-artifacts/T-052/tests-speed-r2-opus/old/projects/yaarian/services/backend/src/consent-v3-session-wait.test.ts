// F-T-029-2461 (from ship/reports/review-artifacts/T-029/pr164-astra-session.test.ts): the dispatcher in delivery.ts must read
// a v3 consent offer's facts AFTER waiting for the session row FOR SHARE, while keeping the era row and pair keys before that wait.
// Real Postgres and WebSockets (requires compose; YAARIAN_DB_TESTS=0 skips).
import { randomUUID } from "node:crypto";

import { CallConsentOffer, ServerEvent, ServerEventV2 } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { startServer } from "./app.js";
import { PairLockScenario, type Role, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (version: "v1" | "v2", id: string) => `/${version}/friendships/${id}/call-consent`;
interface Frame { v: number; eventId: string; type: string; state?: unknown; offer?: CallConsentOffer & { ownVersion: number } }

describe.skipIf(skipDbTests)("F-T-029-2461 v3 session wait (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  const sockets: WebSocket[] = [];
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  const ports = new Map<Role, number>();
  beforeEach(() => { s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }); ports.clear(); });
  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.close();
    await s.finish();
    vi.restoreAllMocks();
  });

  // V is ON and F is OFF, both warmed up: an ON of F is a mutual rise.
  async function world() {
    const [v, f] = await s.users(2);
    return { id: await s.callEnabled(v!, f!, [v!]), v: v!, f: f! };
  }
  type World = Awaited<ReturnType<typeof world>>;
  const put = (role: Role, w: World, who: User, enabled = true) =>
    s.send(role, "PUT", path("v1", w.id), who, { friendshipId: w.id, enabled });
  // A socket on the app of `role`: only events produced by requests sent to that app reach it.
  async function watch(role: Role, who: User, version: 1 | 2 | 3 = 2) {
    let port = ports.get(role);
    if (port === undefined) { port = await startServer(role.app, 0); ports.set(role, port); }
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, [`yaarian.v${version}`, who.sessionToken]);
    sockets.push(socket);
    const frames: Frame[] = [];
    socket.addEventListener("message", (event) => frames.push(JSON.parse(String(event.data)) as Frame));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("WebSocket upgrade failed")), { once: true });
    });
    return {
      frames,
      consent: () => frames.filter((frame) => frame.type === "consent.updated"),
      offers: () => frames.flatMap((frame) => frame.type === "consent.updated" && frame.offer ? [frame.offer] : []),
    };
  }

  it("v3 legacy echo reflects an own OFF committed during session wait", async () => {
    const w = await world(), reader = s.role("reader"), gate = s.role("gate"), writer = s.role("writer");
    const stream = await watch(reader, w.v, 3);
    const held = await s.hold(gate, [["SELECT 1 FROM sessions WHERE account_id=$1 FOR UPDATE", [w.v.accountId]]]);
    expect((await put(reader, w, w.v)).statusCode).toBe(200);
    await s.waitBlocked(reader, gate);
    const off = s.start(() => s.send(writer, "PUT", "/v3/friendships/" + w.id + "/call-consent", w.v,
      { friendshipId: w.id, enabled: false, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: suite.config.CONSENT_ERA }));
    await s.until("OFF committed", async () => (await suite.pool.query(
      "SELECT 1 FROM consents WHERE friendship_id=$1 AND account_id=$2", [w.id, w.v.accountId])).rowCount === 0);
    await held.release();
    expect((await off.promise).statusCode).toBe(200);
    await s.until("v3 consent event", async () => stream.offers().length > 0);
    expect(stream.offers().map(({ mine, ownVersion }) => ({ mine, ownVersion }))).toEqual([{ mine: false, ownVersion: 1 }]);
  });

  it("v3 legacy echo control: with no write during session wait, keeps mine true and ownVersion 0", async () => {
    const w = await world(), reader = s.role("reader"), gate = s.role("gate");
    const stream = await watch(reader, w.v, 3);
    const held = await s.hold(gate, [["SELECT 1 FROM sessions WHERE account_id=$1 FOR UPDATE", [w.v.accountId]]]);
    expect((await put(reader, w, w.v)).statusCode).toBe(200);
    await s.waitBlocked(reader, gate);
    // Lock order preserved: era row FOR SHARE and pair key P shared are already held before the session row wait.
    const probe = await suite.pool.connect();
    try {
      await probe.query("BEGIN");
      await expect(probe.query("SELECT 1 FROM consent_era FOR UPDATE NOWAIT")).rejects.toMatchObject({ code: "55P03" });
      await probe.query("ROLLBACK");
      await probe.query("BEGIN");
      const pair = await probe.query<{ got: boolean }>(
        "SELECT pg_try_advisory_xact_lock(min(lock_seq), max(lock_seq)) AS got FROM accounts WHERE id = ANY($1)",
        [[w.v.accountId, w.f.accountId]]);
      expect(pair.rows[0]?.got).toBe(false);
    } finally {
      await probe.query("ROLLBACK");
      probe.release();
    }
    await held.release();
    await s.until("v3 consent event", async () => stream.offers().length > 0);
    expect(stream.offers().map(({ mine, ownVersion }) => ({ mine, ownVersion }))).toEqual([{ mine: true, ownVersion: 0 }]);
  });

  it("v1 and v2 socket delivery is unchanged for a legacy consent echo", async () => {
    const w = await world(), reader = s.role("reader");
    const [v1, v2] = [await watch(reader, w.v, 1), await watch(reader, w.v, 2)];
    expect((await put(reader, w, w.v)).statusCode).toBe(200);
    await s.until("v1 and v2 consent events", async () => v1.consent().length === 1 && v2.consent().length === 1);
    expect(ServerEvent.parse(v1.consent()[0])).toMatchObject({ v: 1, type: "consent.updated", state: { friendshipId: w.id, mine: true, mutual: false, warmedUp: true } });
    expect(ServerEventV2.parse(v2.consent()[0])).toMatchObject({ v: 2, type: "consent.updated", offer: { friendshipId: w.id, mine: true, mutual: false, warmedUp: true } });
    expect(v2.consent()[0]!.offer).not.toHaveProperty("era");
    expect(v2.consent()[0]!.offer).not.toHaveProperty("ownVersion");
  });
});
