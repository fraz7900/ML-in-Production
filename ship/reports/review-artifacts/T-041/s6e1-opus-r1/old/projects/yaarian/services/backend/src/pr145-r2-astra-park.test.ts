// T-029 S2a (consent/**): friend-write isolation for consent. Design: docs/lock-coupling-design.md on PR #115 (3fdab41),
// section 3 (classes "Consent OFF", "Own settings"), section 4 (Park, Barrier, Oracle) and section 5, slice S2; D-147
// (an OFF never ends a call) and D-182 (v3 OFF already takes A S, P S, C S, the own writer row and the live calls FOR SHARE).
// Rows: H-2081a/b/c (V's chat, call-settings PUT and v3 GET while F's v3 revoke is parked), the settings own-row rule
// (a friend's key-share on V's row never delays V's settings PUT), H-102b (F's OFF holds C S and the live calls).
// Parks: a lock F's request reaches only after its own keys and rows. F's v3 write has a 1 s lock cap (W5), so every
// observation here finishes well inside it. S3 adds the creation side (C X in POST /v1/calls) of H-102b.
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, tableLock, type Role, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const ERA = 1;
type Reply = { statusCode: number; json: () => unknown };
type Statements = Array<string | [string, unknown[]]>;

// Generated ids, receipts and timestamps differ between twins; everything else must be equal (design section 4, oracle 2).
const GENERATED = new Set(["id", "friendshipId", "from", "sentAt", "receipt", "expiresAt"]);
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, GENERATED.has(key) ? "<generated>" : normalize(inner)]));
}
const shape = (reply: Reply) => ({ status: reply.statusCode, body: normalize(reply.json()) });

describe.skipIf(skipDbTests)("T-029 S2a consent locks (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 40_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }); });
  afterEach(async () => { await s.finish(); });

  const v3Path = (id: string) => `/v3/friendships/${id}/call-consent`;
  const legacyPath = (id: string) => `/v1/friendships/${id}/call-consent`;
  const v3Off = (role: Role, id: string, user: User) => () => s.send(role, "PUT", v3Path(id), user,
    { friendshipId: id, enabled: false, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: ERA });
  const ownerRow = (id: string, user: User): Statements =>
    [["SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE", [id, user.accountId]]];
  // P(x, y) exclusive, as a membership transition holds it.
  const pairExclusive = (a: User, b: User): Statements =>
    [["SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq)) FROM accounts WHERE id = ANY($1)", [[a.accountId, b.accountId]]]];

  async function pair() {
    const [f, v] = await s.users(2);
    return { f: f!, v: v!, id: await s.callEnabled(f!, v!) };
  }
  const messagesFrom = async (id: string, user: User) => Number((await suite.pool.query<{ n: string }>(
    "SELECT count(*) AS n FROM messages WHERE friendship_id = $1 AND sender = $2", [id, user.accountId])).rows[0]!.n);
  const settingsOff = async (user: User) => !(await suite.pool.query<{ receive_calls: boolean }>(
    "SELECT receive_calls FROM accounts WHERE id = $1", [user.accountId])).rows[0]!.receive_calls;
  
  // The three requests of H-2081, each with the database predicate that says V's transaction committed.
  const requests = {
    chat: (p: Awaited<ReturnType<typeof pair>>, role: Role) => ({
      send: () => s.chat(p.id, p.v, role),
      committed: async () => (await messagesFrom(p.id, p.v)) > 1,
      conflictingPark: pairExclusive(p.f, p.v),
    }),
    settings: (p: Awaited<ReturnType<typeof pair>>, role: Role) => ({
      send: () => s.send(role, "PUT", "/v1/me/call-settings", p.v, { receiveCalls: false, quietHours: null }),
      committed: () => settingsOff(p.v),
      conflictingPark: [["SELECT 1 FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [p.v.accountId]]] as Statements,
    }),
    // A GET writes nothing, and its reply is held to t+2 s, so neither a database effect nor the reply says V's transaction ended.
    // V's request is complete when it has given back as many pool connections as its idle twin did (F-T-029-1003): a request still
    // blocked on a lock holds its connection.
    v3Get: (p: Awaited<ReturnType<typeof pair>>, role: Role, releases = 1) => {
      let released = 0;
      role.pool.on("release", () => { released += 1; });
      return {
        send: () => s.send(role, "GET", v3Path(p.id), p.v, undefined, { "consent-writer": randomUUID() }),
        committed: async () => released >= releases,
        released: () => released,
        conflictingPark: pairExclusive(p.f, p.v),
      };
    },
  } as const;


  it("1201: redundant v2 OFF must not attempt DELETE", async () => {
    const { f, id } = await pair();
    const friend = s.role("friend");
    const off = () => s.send(friend, "PUT", legacyPath(id).replace("v1", "v2"), f, {friendshipId:id, enabled:false});
    expect((await off()).statusCode).toBe(200);
    const gate = s.role("gate");
    await s.hold(gate, [tableLock("consents")]);
    const result = s.start(off);
    await s.until("finished or blocked", async () => result.done || (await s.blockedBackends(friend, gate)).length > 0);
    console.log(await s.activity());
    expect((await result.promise).statusCode).toBe(200);
  });
  it("1003: original delayed release must not pass while F has already timed out", async () => {
    const [idle, parked] = [await pair(), await pair()];
    const [holder, friend, viewer, idleViewer, gate] = [s.role("holder"), s.role("friend"), s.role("viewer"), s.role("idle"), s.role("gate")];
    const twinRequest = requests.v3Get(idle, idleViewer);
    const twin = shape(await twinRequest.send());
    await s.hold(holder, ownerRow(parked.id, parked.f));
    await s.park(friend, v3Off(friend, parked.id, parked.f), holder);
    const held = await s.hold(gate, ownerRow(parked.id, parked.v));
    await new Promise(resolve => setTimeout(resolve, 250));
    const request = requests.v3Get(parked, viewer, twinRequest.released());
    const pending = s.observe(viewer, friend, request.send, request.committed);
    await s.waitBlocked(viewer, gate);
    await s.until("F timeout", async () => !(await s.blockedBackends(friend)).length);
    await held.release();
    const verdict = await pending;
    expect(verdict.kind).toBe("completed");
    expect(await s.blockedBackends(viewer)).toEqual([]);
    if (verdict.kind === "completed") expect(shape(await verdict.response)).toEqual(twin);
    // Astra's schedule releases V only after F has timed out, so F is no longer blocked when V's connection is returned. The restored
    // H-2081c assertion (friendBlocked = 1, consent-s2a-locks.test.ts) therefore rejects this schedule: here it reports 0.
    if (verdict.kind === "completed") expect(verdict).not.toMatchObject({ friendBlocked: 1 });
    if (verdict.kind === "completed") expect(verdict.friendBlocked).toBe(0);
  });
});
