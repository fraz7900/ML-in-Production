import { vi } from "vitest";
vi.mock("./db.js", async importOriginal => {
  const db = await importOriginal<typeof import("./db.js")>();
  return {...db, lockCallKey: (client: Parameters<typeof db.lockCallKey>[0], ids: string[]) => db.lockCallKey(client, ids, "exclusive")};
});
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

  describe.each([["a", "chat"], ["b", "settings"], ["c", "v3Get"]] as const)("H-2081%s: V's %s while F's v3 revoke is parked", (_row, kind) => {
    it("completes at its own commit, equal to its idle twin", async () => {
      const [idle, parked] = [await pair(), await pair()];
      const [holder, friend, viewer, idleViewer] = [s.role("holder"), s.role("friend"), s.role("viewer"), s.role("idle")];
      const twinRequest = requests[kind](idle, idleViewer);
      const twin = shape(await twinRequest.send());
      await s.hold(holder, ownerRow(parked.id, parked.f));
      await s.park(friend, v3Off(friend, parked.id, parked.f), holder);
      const request = kind === "v3Get" ? requests.v3Get(parked, viewer, (twinRequest as ReturnType<typeof requests.v3Get>).released()) : requests[kind](parked, viewer);
      const verdict = await s.observe(viewer, friend, request.send, request.committed);
      expect(verdict.kind).toBe("completed");
      // V's backends waited on nothing while F's revoke was parked (a GET is held to t+2 s, so F's 1 s lock cap may have expired
      // by the time its reply arrives; the friend's blocked state is only asserted for the writes).
      if (kind !== "v3Get") expect(verdict).toMatchObject({ friendBlocked: 1 });
      expect(await s.blockedBackends(viewer)).toEqual([]);
      if (verdict.kind === "completed") expect(shape(await verdict.response)).toEqual(twin);
    });

    // F-T-029-1003: a GET that waits behind a third connection (here V's own consent row, held by a gate) is not V's idle twin.
    // The oracle must show that: the connection comes back only after the GET gave up on its lock cap, and its reply differs from
    // the twin's, so the assertions of the test above fail for it. (The 500 ms clock of round 1 reported such a GET as completed.)
    it.runIf(kind === "v3Get")("negative control: a GET blocked on a third connection differs from its idle twin", async () => {
      const [idle, p] = [await pair(), await pair()];
      const [holder, gate, friend, viewer, idleViewer] = [s.role("holder"), s.role("gate"), s.role("friend"), s.role("viewer"), s.role("idle")];
      const twinRequest = requests.v3Get(idle, idleViewer);
      const twin = shape(await twinRequest.send());
      await s.hold(holder, ownerRow(p.id, p.f));
      await s.park(friend, v3Off(friend, p.id, p.f), holder);
      const held = await s.hold(gate, ownerRow(p.id, p.v));
      const request = requests.v3Get(p, viewer, twinRequest.released());
      const waiting = s.start(request.send);
      await s.waitBlocked(viewer, gate);
      expect(request.released()).toBeLessThan(twinRequest.released());
      expect(shape(await waiting.promise)).not.toEqual(twin);
      await held.release();
    });

    it("positive control: a conflicting lock held by F's side makes V wait", async () => {
      const p = await pair();
      const [friend, viewer] = [s.role("friend"), s.role("viewer")];
      await s.hold(friend, requests[kind](p, viewer).conflictingPark);
      const verdict = await s.observe(viewer, friend, requests[kind](p, viewer).send, undefined, 1_500);
      expect(verdict).toEqual({ kind: "coupled", blockedBy: "friend" });
    });
  });

  // Own-state rule (section 3 "Own settings"): any friend transaction can take a key share on V's account row (a foreign-key
  // check of an INSERT that references V). FOR UPDATE on that row would wait for it; FOR NO KEY UPDATE does not.
  it("settings: a friend's key share on V's account row does not delay V's call-settings PUT", async () => {
    const [idle, parked] = [await pair(), await pair()];
    const [friend, viewer, idleViewer] = [s.role("friend"), s.role("viewer"), s.role("idle")];
    const twin = shape(await requests.settings(idle, idleViewer).send());
    await s.hold(friend, [["SELECT 1 FROM accounts WHERE id = $1 FOR KEY SHARE", [parked.v.accountId]]]);
    const request = requests.settings(parked, viewer);
    const verdict = await s.observe(viewer, friend, request.send, request.committed);
    expect(verdict.kind).toBe("completed");
    if (verdict.kind === "completed") expect(shape(await verdict.response)).toEqual(twin);
  });

  // F-T-029-1006 (the OFF part), D-200: F's legacy OFF parked at its live-call lock behind a FOR UPDATE holder holds no account row,
  // so V's call-settings PUT (its own row FOR NO KEY UPDATE) completes at once. (V's pair reads take P shared and queue behind the
  // OFF's P exclusive for as long as a GRANT holds the call row: the timing-only residual D-200 accepts; cleanRoom's holds do not
  // count, see cleanup-lock-mode.test.ts and the 1023 reproduction.)
  it("V's call-settings PUT completes while F's legacy OFF waits at the live call behind a grant", async () => {
    const { f, v, id } = await pair();
    const [setup, holder, friend, viewer] = [s.role("setup"), s.role("holder"), s.role("friend"), s.role("viewer")];
    const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId: id });
    const callId = created.json<{ id: string }>().id;
    expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
    await s.hold(holder, [["SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [callId]]]);
    await s.park(friend, legacyOff(friend, id, f), holder);
    const put = await s.observe(viewer, friend, () => s.send(viewer, "PUT", "/v1/me/call-settings", v, { receiveCalls: false, quietHours: null }),
      () => settingsOff(v), 2_000);
    expect(put.kind).toBe("completed");
  });

  // D-200 item 1 (design "own-state refusal before locks"): a redundant legacy OFF takes no call key, stamp or call lock. A holder of
  // C exclusive (no P: the artificial minimum) blocks a real OFF at C, and does not block the redundant one.
  it("legacy: a redundant OFF takes nothing at C; a real OFF waits for the call key", async () => {
    const { f, v, id } = await pair();
    const [holder, friend, other] = [s.role("holder"), s.role("friend"), s.role("other")];
    const cExclusive: Statements = [["SELECT pg_advisory_xact_lock(min(lock_seq)::int, -max(lock_seq)::int) FROM accounts WHERE id = ANY($1)", [[f.accountId, v.accountId]]]];
    expect((await s.send(other, "PUT", legacyPath(id), f, { friendshipId: id, enabled: false })).statusCode).toBe(200);
    await s.hold(holder, cExclusive);
    const redundant = await s.send(friend, "PUT", legacyPath(id), f, { friendshipId: id, enabled: false });
    expect(redundant.statusCode).toBe(200);
    // In a fresh pair F's consent is on: its real OFF waits at C behind a holder of C exclusive.
    const second = await pair();
    await s.hold(s.role("holder2"), [["SELECT pg_advisory_xact_lock(min(lock_seq)::int, -max(lock_seq)::int) FROM accounts WHERE id = ANY($1)", [[second.f.accountId, second.v.accountId]]]]);
    await s.park(s.role("friend2"), legacyOff(s.role("friend2"), second.id, second.f), s.role("holder2"));
  });

  // H-102b, the OFF side. F's OFF takes C shared; an exclusive taker of C (call creation, S3) waits behind it, then sees the OFF.
  describe.each([["v3", v3Off, ownerRow], ["legacy", legacyOff, () => [tableLock("consents")]]] as const)(
    "H-102b: F's %s OFF holds the call key C", (_name, off, parkAt) => {
      it("makes an exclusive taker of C wait, and the taker then sees the OFF", async () => {
        const { f, v, id } = await pair();
        const [holder, friend, creator] = [s.role("holder"), s.role("friend"), s.role("creator")];
        const held = await s.hold(holder, parkAt(id, f) as Statements);
        const parked = await s.park(friend, off(friend, id, f), holder);
        const creation = s.start(() => transact(creator.pool, async (db) => {
          await lockPairKeys(db, [f.accountId, v.accountId], "shared");
          await lockCallKey(db, [f.accountId, v.accountId], "exclusive");
          return (await db.query<{ account_id: string }>("SELECT account_id FROM consents WHERE friendship_id = $1", [id])).rows;
        }));
        await s.waitBlocked(creator, friend, creation);
        await held.release();
        expect((await parked.promise).statusCode).toBeLessThan(300);
        expect((await creation.promise).map((row) => row.account_id)).toEqual([v.accountId]);
      });

      // H-102c negative control (D-200): a grant holds the call row FOR UPDATE; the OFF's live-call lock (FOR KEY SHARE) conflicts
      // with that and only with that, so the OFF waits for the grant's holder and commits after it, and a mint afterwards is
      // refused. (cleanRoom's FOR NO KEY UPDATE is the case where it does NOT wait: cleanup-lock-mode.test.ts.)
      it("waits for a FOR UPDATE holder of the live call (a grant), commits after it, and a mint then is refused", async () => {
        const { f, v, id } = await pair();
        const setup = s.role("setup");
        const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId: id });
        const callId = created.json<{ id: string }>().id;
        expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
        const [holder, friend] = [s.role("holder"), s.role("friend")];
        const held = await s.hold(holder, [["SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [callId]]]);
        const parked = await s.park(friend, off(friend, id, f), holder);
        await new Promise((resolve) => setTimeout(resolve, 500));
        expect(parked.done).toBe(false);
        expect((await suite.pool.query("SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, f.accountId])).rowCount).toBe(1);
        await held.release();
        expect((await parked.promise).statusCode).toBeLessThan(300);
        expect((await suite.pool.query("SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, f.accountId])).rowCount).toBe(0);
        expect((await s.send(setup, "POST", `/v1/calls/${callId}/token`, v)).statusCode).toBe(403);
      });

      // F-T-029-1005: C shared, not C exclusive. A second OFF (another taker of C shared) must not wait behind F's parked OFF;
      // an OFF that held C exclusive would block it, and the exclusive taker above could not tell the two apart.
      // The legacy OFF holds P exclusive (D-200), so a second taker would wait on P, not C: its C mode is asserted from pg_locks in
      // pr145-astra-pair.test.ts ("legacy OFF must hold P exclusive and C shared").
      it.runIf(_name === "v3")("lets another taker of C shared through while F's OFF is parked (C S, not C X)", async () => {
        const { f, v, id } = await pair();
        const [holder, friend, other] = [s.role("holder"), s.role("friend"), s.role("other")];
        await s.hold(holder, parkAt(id, f) as Statements);
        await s.park(friend, off(friend, id, f), holder);
        const taking = s.start(() => transact(other.pool, async (db) => {
          await lockPairKeys(db, [f.accountId, v.accountId], "shared");
          await lockCallKey(db, [f.accountId, v.accountId], "shared");
        }));
        // F's v3 write has a 1 s lock cap, so a taker that waited could still finish: judge by waiting, not by finishing.
        let waited = false;
        while (!taking.done) { waited ||= (await s.blockedBackends(other)).length > 0; await new Promise((r) => setTimeout(r, 15)); }
        await taking.promise;
        expect(waited).toBe(false);
      });

      // H-102c, the OFF side: a mint holds the call row FOR UPDATE. The OFF waits for it (FOR SHARE) and never ends the call.
      it("waits for a holder of the live call's row, then commits, and the call stays accepted (D-147)", async () => {
        const { f, v, id } = await pair();
        const setup = s.role("setup");
        const created = await s.send(setup, "POST", "/v1/calls", v, { friendshipId: id });
        expect(created.statusCode).toBe(201);
        const callId = created.json<{ id: string }>().id;
        expect((await s.send(setup, "POST", `/v1/calls/${callId}/actions`, f, { callId, action: "accept" })).statusCode).toBe(200);
        const [holder, friend] = [s.role("holder"), s.role("friend")];
        const held = await s.hold(holder, [["SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [callId]]]);
        const parked = await s.park(friend, off(friend, id, f), holder);
        await held.release();
        expect((await parked.promise).statusCode).toBeLessThan(300);
        const after = await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [callId]);
        expect(after.rows).toEqual([{ state: "accepted" }]);
        expect((await suite.pool.query("SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, f.accountId])).rowCount).toBe(0);
      });
    });
});
