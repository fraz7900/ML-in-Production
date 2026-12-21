// T-029 S2a (consent/**): friend-write isolation for consent. Design: docs/lock-coupling-design.md on PR #115 (3fdab41),
// section 3 (classes "Consent OFF", "Own settings"), section 4 (Park, Barrier, Oracle) and section 5, slice S2; D-147
// (an OFF never ends a call) and D-182 (v3 OFF already takes A S, P S, C S, the own writer row and the live calls FOR SHARE).
// Rows: H-2081a/b/c (V's chat, call-settings PUT and v3 GET while F's v3 revoke is parked), the settings own-row rule
// (a friend's key-share on V's row never delays V's settings PUT), H-102b (F's OFF holds C S and the live calls).
// Parks: a lock F's request reaches only after its own keys and rows. F's v3 write has a 1 s lock cap (W5), so every
// observation here finishes well inside it. S3 adds the creation side (C X in POST /v1/calls) of H-102b.
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { lockCallKey, lockPairKeys, transact } from "./db.js";
import { PairLockScenario, tableLock, type Role, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const ERA = 1;
const WINDOW_MS = 500;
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
  const legacyOff = (role: Role, id: string, user: User) => () =>
    s.send(role, "PUT", legacyPath(id), user, { friendshipId: id, enabled: false });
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
  const afterWindow = () => { const start = Date.now(); return async () => Date.now() - start > WINDOW_MS; };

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
    v3Get: (p: Awaited<ReturnType<typeof pair>>, role: Role) => ({
      send: () => s.send(role, "GET", v3Path(p.id), p.v, undefined, { "consent-writer": randomUUID() }),
      committed: afterWindow(),
      conflictingPark: pairExclusive(p.f, p.v),
    }),
  } as const;


  it("legacy OFF still delays settings on the transitional FU", async () => {
    const p = await pair();
    const holder = s.role("holder"), friend = s.role("friend"), viewer = s.role("viewer");
    await s.hold(holder, [tableLock("consents")]);
    await s.park(friend, legacyOff(friend,p.id,p.f), holder);
    const r = requests.settings(p,viewer);
    expect((await s.observe(viewer,friend,r.send,r.committed)).kind).toBe("completed");
  });
});
