// T-029 S3a (calls/**): the keyed lockCall (A S, P S, call row FOR UPDATE; no account FOR UPDATE), GET call as a plain projection
// and the terminal call path without keys. Design: docs/lock-coupling-design.md on PR #115 (3fdab41), section 3 (classes "Call
// mutation", "Call read", "Terminal call path"), section 4 (Park, Barrier, Oracle) and section 5, slice S3.
// Rows: H-2044 (v3), H-150, H-111, H-102c (the mint side) and the keyless terminal path (H-147 stays green: pr111 test).
// F's request is parked either at a held lock (as in consent-s2a-locks.test.ts) or inside a media RPC under its own locks: the
// stub below holds `probe` or `close` until the test releases it, so F's backend sits idle in its open transaction.
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { lockCall } from "./calls/routes.js";
import { lockMembership, lockPairKeys, transact } from "./db.js";
import { PairLockScenario, tableLock, type Role, type Suite, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const ERA = 1;
const TRIES = 5;
// F's parked revoke waits 1 s at its lock, then the program ends it (consent/v3.ts). A request is slow when it needs a
// quarter of that second up to its commit: some tens of ms are usual, and one that needs less is far from using F's up.
const SLOW_MS = 250;
type Reply = { statusCode: number; json: () => unknown };
type Statements = Array<string | [string, unknown[]]>;
interface Gate { entered: Promise<void>; release: () => void }

const GENERATED = new Set(["receipt"]);
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, GENERATED.has(key) ? "<generated>" : normalize(inner)]));
}
const shape = (reply: Reply) => ({ status: reply.statusCode, body: normalize(reply.json()) });

// A room stub that remembers the rooms it opened (so a mint succeeds) and holds one armed RPC until released.
function liveMedia() {
  const rooms = new Map<string, { nonce: string; sid: string }>();
  const armed: Partial<Record<"probe" | "close", { enter: () => void; released: Promise<void> }>> = {};
  const releases: Array<() => void> = [];
  const arm = (which: "probe" | "close"): Gate => {
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((resolve) => { enter = resolve; });
    const released = new Promise<void>((resolve) => { release = resolve; });
    armed[which] = { enter, released };
    releases.push(release);
    return { entered, release };
  };
  const pass = async (which: "probe" | "close") => {
    const gate = armed[which];
    if (!gate) return;
    delete armed[which];
    gate.enter();
    await gate.released;
  };
  const media: Media = {
    probe: async (id) => { await pass("probe"); return rooms.get(id) ?? null; },
    open: async (id, nonce) => { rooms.set(id, { nonce, sid: `RM_${id}` }); return `RM_${id}`; },
    occupied: async () => true,
    close: async (id) => { await pass("close"); rooms.delete(id); },
    rooms: async () => [], participants: async () => [], remove: async () => undefined,
  };
  return { media, arm, releaseAll: () => releases.forEach((release) => release()) };
}

describe.skipIf(skipDbTests)("T-029 S3a keyed lockCall (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 40_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  let m: ReturnType<typeof liveMedia>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => {
    m = liveMedia();
    s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }, m.media);
  });
  afterEach(async () => { m.releaseAll(); await s.finish(); });

  const v3Path = (id: string) => `/v3/friendships/${id}/call-consent`;
  const v3Off = (role: Role, id: string, user: User) => () => s.send(role, "PUT", v3Path(id), user,
    { friendshipId: id, enabled: false, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: ERA });
  const ownerRow = (id: string, user: User): Statements =>
    [["SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE", [id, user.accountId]]];
  const pairExclusive = (a: User, b: User): Statements =>
    [["SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq)) FROM accounts WHERE id = ANY($1)", [[a.accountId, b.accountId]]]];
  const action = (role: Role, callId: string, user: User, name: "accept" | "end") =>
    s.send(role, "POST", `/v1/calls/${callId}/actions`, user, { callId, action: name });
  const getCall = (role: Role, callId: string, user: User) => s.send(role, "GET", `/v1/calls/${callId}`, user);
  const mintToken = (role: Role, callId: string, user: User) => s.send(role, "POST", `/v1/calls/${callId}/token`, user);

  // `caller` rings, `callee` accepts (the accepting session is the one that may mint).
  async function liveCall(caller: User, callee: User, friendshipId: string) {
    const setup = s.role("setup");
    const created = await s.send(setup, "POST", "/v1/calls", caller, { friendshipId });
    expect(created.statusCode).toBe(201);
    const callId = created.json<{ id: string }>().id;
    expect((await action(setup, callId, callee, "accept")).statusCode).toBe(200);
    return callId;
  }
  async function pair() {
    const [f, v] = await s.users(2);
    return { f: f!, v: v!, id: await s.callEnabled(f!, v!) };
  }
  const messagesFrom = async (id: string, user: User) => Number((await suite.pool.query<{ n: string }>(
    "SELECT count(*) AS n FROM messages WHERE friendship_id = $1 AND sender = $2", [id, user.accountId])).rows[0]!.n);
  // The number of rows one probe transaction gets; it rolls back at once, so a granted lock is not kept.
  async function probeRows(sql: string, args: unknown[]) {
    const probe = await s.role("probe").pool.connect();
    try {
      await probe.query("BEGIN");
      return (await probe.query(sql, args)).rowCount;
    } finally {
      await probe.query("ROLLBACK").catch(() => undefined);
      probe.release();
    }
  }

  // A v3 GET writes nothing and its reply is held to t+2 s: V's request is complete when it gave back as many pool connections
  // as its idle twin did (F-T-029-1003, as in consent-s2a-locks.test.ts).
  function v3Get(id: string, user: User, role: Role, releases = 1) {
    let released = 0;
    let committedAt = Infinity;
    role.pool.on("release", () => { released += 1; if (released === releases) committedAt = performance.now(); });
    return {
      send: () => s.send(role, "GET", v3Path(id), user, undefined, { "consent-writer": randomUUID() }),
      committed: async () => released >= releases,
      committedAt: () => committedAt,
      released: () => released,
    };
  }

  // An idle request like V's: the time from its send to its commit. A refused one says nothing about the machine.
  async function idleTime(id: string, user: User, role: Role, releases: number) {
    const request = v3Get(id, user, role, releases);
    const sent = performance.now();
    expect((await request.send()).statusCode).toBe(200);
    return request.committedAt() - sent;
  }

  // T-029 S4: the mint's probe RPC now runs BEFORE its locks, so a parked probe holds nothing (rooms-s4.test.ts). A mint that holds
  // its locks (A S, P S, the call row) is parked at its call_participants INSERT instead: the same held-lock state the probe park
  // produced on main. D-155 item 2: a schedule change only, every assertion below is unchanged. The table lock stops the INSERT
  // before its foreign-key checks, so the parked mint holds no account row (T-029 S5c).
  async function parkMintWithLocks(friend: Role, callId: string, user: User) {
    const gate = await s.hold(s.role("mintgate"), ["LOCK TABLE call_participants IN SHARE ROW EXCLUSIVE MODE"]);
    const minting = await s.park(friend, () => mintToken(friend, callId, user), s.role("mintgate"));
    return { minting, release: gate.release };
  }

  describe("H-2044 (v3): V is OFF toward F, F's revoke and F's G-F mint are parked", () => {
    async function scenario() {
      const [g, f, v] = await s.users(3);
      const [vf, gf] = [await s.callEnabled(f!, v!), await s.callEnabled(g!, f!)];
      const callId = await liveCall(g!, f!, gf);
      expect((await v3Off(s.role("setup"), vf, v!)()).statusCode).toBeLessThan(300);
      return { g: g!, f: f!, v: v!, vf, gf, callId };
    }

    it("V's v3 GET completes at its own commit, equal to its idle twin", async () => {
      const { f, v, vf, callId } = await scenario();
      const [holder, friend, viewer, idleViewer] = [s.role("holder"), s.role("friend"), s.role("viewer"), s.role("idle")];
      // Two others, with whom F has nothing to do: the idle request of a try asks for their pair.
      const [other, idler] = await s.users(2);
      const away = await s.callEnabled(other!, idler!);
      const twinRequest = v3Get(vf, v, idleViewer);
      const twin = shape(await twinRequest.send());
      // Counted now: the idle role asks again below, and `twinRequest` would count those releases as well.
      const releases = twinRequest.released();
      // The mint first: parking it is the slow step, and the program lets F's revoke wait 1 s at its lock and no longer.
      // The mint runs on its own role so that `friendBlocked` still counts only F's parked revoke (a blocked mint would make it 2).
      await parkMintWithLocks(s.role("minter"), callId, f);
      await s.hold(holder, ownerRow(vf, f));
      for (let tries = 1; ; tries++) {
        const revoking = await s.park(friend, v3Off(friend, vf, f), holder);
        const parkedAt = performance.now();
        const request = v3Get(vf, v, viewer, releases);
        const verdict = await s.observe(viewer, friend, request.send, request.committed);
        // On a busy machine F's second can run out before the test sees F still waiting. A try is made again only when
        // F's revoke ended with 503 and either V was quick (it waited for nobody, so the test's look at F came late) or
        // V and an idle request, sent at once in the same try, were both slow. A V that waits for F is not quick, and the
        // idle request asks for a pair that nothing held on F's side can slow. V's reply has to be the twin's in that try.
        if (tries < TRIES && verdict.kind === "completed" && !verdict.friendBlocked) {
          const idling = idleTime(away, idler!, idleViewer, releases);
          expect(shape(await verdict.response)).toEqual(twin);
          const idleSlow = await idling >= SLOW_MS;
          const quick = request.committedAt() - parkedAt < SLOW_MS;
          if ((quick || idleSlow) && (await revoking.promise).statusCode === 503) continue;
        }
        expect(verdict).toMatchObject({ kind: "completed", friendBlocked: 1 });
        if (verdict.kind === "completed") expect(shape(await verdict.response)).toEqual(twin);
        break;
      }
    });

    // F-T-029-1661 (Opus repro pr158-opus-item1-no-account-fu): scope item 1 is "lockCall takes no account FOR UPDATE". The v3 GET above
    // reads no account row lock, so it cannot see it (it is green on main's lockCall too). V's block of F takes FOR KEY SHARE on
    // F's account row via the foreign-key check of the blocks INSERT (lockMembership dropped its explicit share in S5d-2), which
    // conflicts with the account FOR UPDATE main's lockCall holds across F's parked mint.
    it("V's block of F completes while F's G-F mint is parked under lockCall (no account FOR UPDATE; red with main's lockCall)", async () => {
      const { f, v, callId } = await scenario();
      const [friend, viewer] = [s.role("friend"), s.role("viewer")];
      const { minting } = await parkMintWithLocks(friend, callId, f);
      const verdict = await s.observe(viewer, friend, () => s.send(viewer, "POST", "/v1/blocks", v, { accountId: f.accountId }));
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect((await verdict.response).statusCode).toBe(204);
      expect(minting.done).toBe(false);
    });

    // D-215 rows with F's G-F mint parked under lockCall (at its call_participants INSERT since S4) (A S, P S, call FU; no account row
    // lock since S5c). Mutant "lockCall = main's lockAccounts" turns (i) above and (ii) red.
    async function parkedMint() {
      const made = await scenario();
      const friend = s.role("friend");
      const { minting } = await parkMintWithLocks(friend, made.callId, made.f);
      return { ...made, friend, minting };
    }

    it("(ii) F's own call-settings PUT completes while F's mint is parked", async () => {
      const { f } = await parkedMint();
      const own = s.role("own");
      const verdict = await s.observe(own, s.role("friend"), () => s.send(own, "PUT", "/v1/me/call-settings", f, { receiveCalls: false, quietHours: null }));
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect((await verdict.response).statusCode).toBe(200);
    });

    it("(iii) V's chat to F completes while F's mint is parked, with its idle twin's status", async () => {
      const { v, vf } = await parkedMint();
      // F-T-029-1702: the body carries friendshipId (the contract requires it), and both replies are asserted as successes, so two
      // validation errors can no longer pass as equal.
      const twin = await s.chat(vf, v, s.role("idle"));
      const viewer = s.role("viewer");
      const verdict = await s.observe(viewer, s.role("friend"), () => s.chat(vf, v, viewer));
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect([twin.statusCode, (await verdict.response).statusCode]).toEqual([201, 201]);
    });

    // F-T-029-1703 and 1721, reversed by S5c (D-155 item 2: the expectation is the opposite on purpose). Until S5c the parked mint
    // held a key share on both account rows, so a FOR UPDATE probe on G's row failed with 55P03. That share is gone: the probe is
    // granted. Mutant "lockCall takes shareAccountRows again" turns this red.
    it("a FOR UPDATE probe on F's and G's account rows is granted while F's mint is parked (no account row lock, S5c)", async () => {
      const { f, g, friend, minting } = await parkedMint();
      expect(await probeRows("SELECT 1 FROM accounts WHERE id = ANY($1) FOR UPDATE NOWAIT", [[f.accountId, g.accountId]])).toBe(2);
      expect(await s.blockedBackends(friend, s.role("mintgate"))).toHaveLength(1);
      expect(minting.done).toBe(false);
    });

    // The probe above means nothing unless the mint really is parked and holding something: the same probe on its call row fails.
    it("positive control: F's parked mint holds its call row, so the same probe on the call row fails with 55P03", async () => {
      const { callId, friend, minting } = await parkedMint();
      await expect(probeRows("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE NOWAIT", [callId])).rejects.toMatchObject({ code: "55P03" });
      expect(await s.blockedBackends(friend, s.role("mintgate"))).toHaveLength(1);
      expect(minting.done).toBe(false);
    });

    it("positive control: a conflicting lock held by F's side makes V wait", async () => {
      const { f, v, vf } = await scenario();
      const [friend, viewer] = [s.role("friend"), s.role("viewer")];
      await s.hold(friend, pairExclusive(f, v));
      const verdict = await s.observe(viewer, friend, v3Get(vf, v, viewer).send, undefined, 1_500);
      expect(verdict).toEqual({ kind: "coupled", blockedBy: "friend" });
    });
  });

  // The legacy-order row of D-215 / F-T-029-1641, re-pointed by S5c (D-155 item 2). Until S5c the holder took the account rows FOR
  // UPDATE by hand, as the legacy routes did; no route does that any more, and the mint takes no account row lock that could order it
  // against such a holder. The order that remains is membership's (block): the pair key P exclusive first, then the call row. The
  // holder takes it through the real lockMembership. The mint must queue at the pair key, never holding the call row the holder
  // wants: mutant "lockCall takes the call row before the pair keys" deadlocks (40P01). The pg_locks row shows where it is parked.
  it("a membership holder (P exclusive) that then locks the call row does not deadlock with a mint", async () => {
    const { f, v, id } = await pair();
    const callId = await liveCall(v, f, id);
    const [holder, minter] = [s.role("holder"), s.role("minter")];
    let holding!: () => void;
    let proceed!: () => void;
    const held = new Promise<void>((resolve) => { holding = resolve; });
    const gate = new Promise<void>((resolve) => { proceed = resolve; });
    const legacy = s.start(() => transact(holder.pool, async (db) => {
      await lockMembership(db, f.accountId, v.accountId);
      holding();
      await gate;
      await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [callId]);
      return "locked";
    }));
    await held;
    try {
      const mint = await s.park(minter, () => mintToken(minter, callId, f), holder);
      const waiting = await suite.pool.query(
        "SELECT locktype, mode, classid::bigint > 0 AS pair_key FROM pg_locks WHERE NOT granted AND pid = ANY($1)",
        [await s.blockedBackends(minter, holder)]);
      expect(waiting.rows).toEqual([{ locktype: "advisory", mode: "ShareLock", pair_key: true }]);
      proceed();
      expect((await mint.promise).statusCode).toBe(200);
    } finally {
      proceed();
    }
    expect(await legacy.promise).toBe("locked");
  });

  // T-029 S5c: POST /v1/calls parked at its calls INSERT (before the insert's foreign-key checks) holds its keys and no account row.
  // Mutant "POST takes shareAccountRows again" turns the first probe red; the second proves POST is parked holding its call key C.
  it("a POST parked at its calls INSERT leaves both account rows free and holds the pair's call key", async () => {
    const { f, v, id } = await pair();
    const [holder, poster] = [s.role("holder"), s.role("poster")];
    const gate = await s.hold(holder, [tableLock("calls")]);
    const posting = await s.park(poster, () => s.send(poster, "POST", "/v1/calls", f, { friendshipId: id }), holder);
    const parked = await suite.pool.query<{ query: string }>(
      "SELECT query FROM pg_stat_activity WHERE pid = ANY($1)", [await s.blockedBackends(poster, holder)]);
    expect(parked.rows).toEqual([{ query: expect.stringContaining("INSERT INTO calls") }]);
    expect(await probeRows("SELECT 1 FROM accounts WHERE id = ANY($1) FOR UPDATE NOWAIT", [[f.accountId, v.accountId]])).toBe(2);
    expect(await probeRows(`SELECT 1 FROM (SELECT min(lock_seq) AS lo, max(lock_seq) AS hi FROM accounts WHERE id = ANY($1)) k
      WHERE pg_try_advisory_xact_lock_shared(k.lo, -k.hi)`, [[f.accountId, v.accountId]])).toBe(0);
    expect(posting.done).toBe(false);
    await gate.release();
    expect((await posting.promise).statusCode).toBe(201);
  });

  // Join-check re-entry (D-215, S4, S5d-1): the join check holds A S, P S and the call row when it calls lockCall, and a mint is already
  // queued behind it. lockCall's keys and call FU are re-acquisitions of locks the check holds, granted at once, so the check decides
  // without waiting for the queued mint, and the mint then gets 200. (Until S4 the prelock held the account rows FOR UPDATE and until
  // S5d-1 their key share; the model follows the real prelock and the assertions are unchanged, D-155 item 2.)
  it("join-check re-entry: lockCall under the pair keys and call FU prelock is granted while a mint is queued behind it", async () => {
    const { f, v, id } = await pair();
    const callId = await liveCall(v, f, id);
    const [joiner, minter] = [s.role("joiner"), s.role("minter")];
    let holding!: () => void;
    let proceed!: () => void;
    const prelocked = new Promise<void>((resolve) => { holding = resolve; });
    const gate = new Promise<void>((resolve) => { proceed = resolve; });
    const join = s.start(() => transact(joiner.pool, async (db) => {
      await lockPairKeys(db, [f.accountId, v.accountId], "shared");
      await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [callId]);
      holding();
      await gate;
      return (await lockCall(db, callId)).call.id;
    }));
    await prelocked;
    const mint = await s.park(minter, () => mintToken(minter, callId, f), joiner);
    proceed();
    expect(await join.promise).toBe(callId);
    expect((await mint.promise).statusCode).toBe(200);
  });

  describe("H-150: GET call is a projection", () => {
    it("completes while F's live-call mutation (a mint inside its RPC) holds the call, equal to its idle twin", async () => {
      const { f, v, id } = await pair();
      const callId = await liveCall(v, f, id);
      const [friend, viewer, idleViewer] = [s.role("friend"), s.role("viewer"), s.role("idle")];
      const twin = shape(await getCall(idleViewer, callId, v));
      expect(twin).toMatchObject({ status: 200, body: { state: "accepted" } });
      const { minting } = await parkMintWithLocks(friend, callId, f);
      const verdict = await s.observe(viewer, friend, () => getCall(viewer, callId, v));
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect(shape(await verdict.response)).toEqual(twin);
      expect(minting.done).toBe(false);
    });

    it("projects expired for a stale ringing row and writes nothing", async () => {
      const { f, v, id } = await pair();
      const created = await s.send(s.role("setup"), "POST", "/v1/calls", v, { friendshipId: id });
      const callId = created.json<{ id: string }>().id;
      await suite.pool.query("UPDATE calls SET created_at = clock_timestamp() - interval '70 seconds', ring_expires_at = clock_timestamp() - interval '10 seconds' WHERE id = $1", [callId]);
      const reply = await getCall(s.role("viewer"), callId, f);
      expect(reply.json()).toMatchObject({ state: "expired" });
      const stored = await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [callId]);
      expect(stored.rows).toEqual([{ state: "ringing" }]);
    });

    it("projects ended for an accepted call past its deadline and writes nothing (the sweep persists it)", async () => {
      const { f, v, id } = await pair();
      const callId = await liveCall(v, f, id);
      await suite.pool.query("UPDATE calls SET accepted_at = clock_timestamp() - interval '3 days' WHERE id = $1", [callId]);
      expect((await getCall(s.role("viewer"), callId, f)).json()).toMatchObject({ state: "ended" });
      const stored = await suite.pool.query("SELECT state, (SELECT count(*) FROM room_cleanup WHERE call_id = $1)::int AS cleanups FROM calls WHERE id = $1", [callId]);
      expect(stored.rows).toEqual([{ state: "accepted", cleanups: 0 }]);
    });

    it("positive control: a mutation of the same call (V's hang-up) waits for F's mint", async () => {
      const { f, v, id } = await pair();
      const callId = await liveCall(v, f, id);
      const [friend, viewer] = [s.role("friend"), s.role("viewer")];
      await parkMintWithLocks(friend, callId, f);
      const verdict = await s.observe(viewer, friend, () => action(viewer, callId, v, "end"), undefined, 1_500);
      expect(verdict).toEqual({ kind: "coupled", blockedBy: "friend" });
    });
  });

  // H-111: cleanRoom holds the call row (FOR NO KEY UPDATE) across its RPCs, and no key. The requests below hold no pair lock that
  // a membership transition could queue behind.
  describe("H-111: cleanRoom is parked at close", () => {
    async function closing() {
      const { f, v, id } = await pair();
      const callId = await liveCall(v, f, id);
      const [closer, viewer] = [s.role("closer"), s.role("viewer")];
      const parkedClose = m.arm("close");
      s.start(() => action(closer, callId, f, "end"));
      await parkedClose.entered;
      return { f, v, id, callId, closer, viewer };
    }

    it("F's GET call completes", async () => {
      const { f, callId, closer, viewer } = await closing();
      const verdict = await s.observe(viewer, closer, () => getCall(viewer, callId, f));
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect(shape(await verdict.response)).toMatchObject({ status: 200, body: { state: "ended" } });
    });

    it("V's chat completes", async () => {
      const { v, id, closer, viewer } = await closing();
      const before = await messagesFrom(id, v);
      const verdict = await s.observe(viewer, closer, () => s.chat(id, v, viewer), async () => (await messagesFrom(id, v)) > before);
      expect(verdict.kind).toBe("completed");
    });

    it("a V-F block completes", async () => {
      const { f, v, closer, viewer } = await closing();
      const verdict = await s.observe(viewer, closer, () => s.send(viewer, "POST", "/v1/blocks", v, { accountId: f.accountId }));
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect((await verdict.response).statusCode).toBe(204);
    });

    // The terminal path (a repeated end waits for cleanRoom on the call row) holds no key, so a block of the pair never queues
    // behind it and chat never queues behind the block.
    it("a repeated end waiting for cleanRoom holds no key: a V-F block completes behind it", async () => {
      const { f, v, callId, closer } = await closing();
      const [repeat, blocker] = [s.role("repeat"), s.role("blocker")];
      const waiting = s.start(() => action(repeat, callId, v, "end"));
      await s.waitBlocked(repeat, closer, waiting);
      const verdict = await s.observe(blocker, repeat, () => s.send(blocker, "POST", "/v1/blocks", f, { accountId: v.accountId }));
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect((await verdict.response).statusCode).toBe(204);
    });
  });

  // H-102c, the mint side (D-147, D-200): V's mint holds the call row FOR UPDATE inside its RPC; F's OFF waits for it, the call stays
  // accepted, the mint's grant precedes the withdrawal, and no token is issued after the OFF commits.
  it("H-102c: V's mint holds the call and F's OFF waits; the call stays accepted and a later mint is refused", async () => {
    const { f, v, id } = await pair();
    const callId = await liveCall(f, v, id);
    const [minter, friend] = [s.role("minter"), s.role("friend")];
    const { minting, release } = await parkMintWithLocks(minter, callId, v);
    const off = await s.park(friend, v3Off(friend, id, f), minter);
    await release();
    const minted = await minting.promise;
    expect(minted.statusCode).toBe(200);
    expect(minted.json<{ token?: string }>().token).toEqual(expect.any(String));
    expect((await off.promise).statusCode).toBeLessThan(300);
    const stored = await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [callId]);
    expect(stored.rows).toEqual([{ state: "accepted" }]);
    expect((await mintToken(s.role("later"), callId, v)).statusCode).toBe(403);
  });

  // T-029 S5c: POST takes A S, P S, C X, warm-up (a read for a pair whose edge is persisted), then the previous call's row (no
  // account row lock). V's mint holds that row after its own A S, P S and call FU (no account row lock), so the two orders agree
  // at every level and POST just queues behind the mint: no 40P01, the mint completes, then POST replies.
  it("P-deadlock (D-215): F's replacing POST queues behind V's parked mint of the pair's accepted call, and neither deadlocks", async () => {
    const { f, v, id } = await pair();
    const callId = await liveCall(f, v, id);
    const [minter, poster] = [s.role("minter"), s.role("poster")];
    // S4: the mint's probe runs before its locks, so the mint is parked while it holds them (D-155 item 2: schedule only).
    const { minting, release } = await parkMintWithLocks(minter, callId, v);
    const replacing = await s.park(poster, () => s.send(poster, "POST", "/v1/calls", f, { friendshipId: id }), minter);
    await release();
    expect((await minting.promise).statusCode).toBe(200);
    expect((await replacing.promise).statusCode).toBe(409);
    const stored = await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [callId]);
    expect(stored.rows).toEqual([{ state: "accepted" }]);
  });
});
