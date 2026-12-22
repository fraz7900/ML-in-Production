// T-029 S5b fix pass 1 (PR #164): reproductions of F-T-029-2441, 2442 and 2443. Each is a fact read before a wait of the legacy
// consent routes and used after it. On main the account FOR UPDATE made these requests wait BEFORE they read.
//  - 2441: confirm checks the receipt's expiry, then waits for the friendship row.
//  - 2442: GET reads the warm-up and the toggles in two statements, and a v3 ON commits between them.
//  - 2443: warm-up waits for the friendship row, then mints the offer and the event from the row read before the wait.
// The holder of the row in 2441 and 2443 is a real confirm request (and, for one 2441 row, a real message list's warm-up),
// parked after its UPDATE by a test-only trigger.
import { randomInt, randomUUID } from "node:crypto";

import { CallConsentOffer, CallConsentState } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { openReceipt } from "./consent/receipts.js";
import { warmEligibleFriendships } from "./consent/routes.js";
import * as warmup from "./consent/warmup.js";
import { Delivery } from "./delivery.js";
import { PairLockScenario, type Role, type Suite, type User } from "./pair-lock-harness.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (version: "v1" | "v2" | "v3", id: string) => `/${version}/friendships/${id}/call-consent`;
function latch() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

describe.skipIf(skipDbTests)("T-029 S5b fix 1: facts read before a wait (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }); });
  afterEach(async () => {
    await s.finish();
    vi.restoreAllMocks();
  });

  // V is side a of the friendship (lower account id), F side b. Not warmed up: `since` is now and there are no messages.
  async function world() {
    const [v, f] = await s.users(2);
    return { id: await s.befriend(v!, f!), v: v!, f: f! };
  }
  type World = Awaited<ReturnType<typeof world>>;
  async function receiptFor(w: World, who: User): Promise<string> {
    const reply = await s.send(s.role("setup"), "GET", path("v2", w.id), who);
    return CallConsentOffer.parse(reply.json()).receipt;
  }
  const confirm = (role: Role, w: World, who: User, receipt: string) =>
    s.send(role, "POST", `${path("v2", w.id)}/confirm`, who, { receipt });
  async function stored(w: World, side: "a" | "b") {
    const { rows } = await suite.pool.query<{ revision: string | null; value: number | null; generation: string }>(`
      SELECT consent_confirmed_revision_${side}::text AS revision, consent_confirmed_value_${side} AS value,
        consent_generation_${side}::text AS generation FROM friendships WHERE id = $1`, [w.id]);
    return rows[0]!;
  }
  // Friendship older than 24 h with one message from each side: warm by the projection, the edge not persisted yet.
  async function warmByAge(w: World) {
    await suite.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [w.id]);
    for (const sender of [w.v, w.f]) {
      await suite.pool.query("INSERT INTO messages VALUES ($1,$2,$3,'hi',now())", [`msg_${randomUUID()}`, w.id, sender.accountId]);
    }
  }

  // A real request, parked right after its UPDATE of `column` of the friendship row: it holds that row until release().
  async function parkAfterWrite(w: World, column: string, run: (role: Role) => Promise<{ statusCode: number }>) {
    const key = randomInt(1, 2 ** 31);
    await suite.pool.query(`CREATE FUNCTION park_${key}() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN PERFORM pg_advisory_xact_lock(${key}::bigint); RETURN NEW; END $$`);
    await suite.pool.query(`CREATE TRIGGER park_${key} AFTER UPDATE OF ${column} ON friendships
      FOR EACH ROW WHEN (NEW.id = '${w.id}') EXECUTE FUNCTION park_${key}()`);
    const [gate, holder] = [s.role("gate"), s.role("holder")];
    const held = await s.hold(gate, [["SELECT pg_advisory_xact_lock($1::bigint)", [key]]]);
    const request = await s.park(holder, () => run(holder), gate);
    return { role: holder, request, release: held.release };
  }
  const parkConfirm = (w: World, who: User, side: "a" | "b", receipt: string) =>
    parkAfterWrite(w, `consent_generation_${side}`, (role) => confirm(role, w, who, receipt));

  it.each([
    { name: "expired during the wait", skewMs: 61_000, status: 410, body: { error: "receipt_expired" }, generation: "0" },
    { name: "positive control, still valid after the wait", skewMs: 0, status: 200, body: { revision: 1 }, generation: "1" },
  ])("2441 confirm waiting for the friendship row, receipt $name: $status", async ({ skewMs, status, body, generation }) => {
    const w = await world();
    const mine = await receiptFor(w, w.v);
    const holding = await parkConfirm(w, w.f, "b", await receiptFor(w, w.f));
    const before = await stored(w, "a");
    let skew = 0;
    const realNow = Date.now.bind(Date);
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + skew);
    const viewer = s.role("viewer");
    const pending = await s.park(viewer, () => confirm(viewer, w, w.v, mine), holding.role);
    skew = skewMs;
    await holding.release();
    expect((await holding.request.promise).statusCode).toBe(200);
    const reply = await pending.promise;
    expect({ status: reply.statusCode, body: reply.json() }).toEqual({ status, body });
    const after = await stored(w, "a");
    expect(after.generation).toBe(generation);
    if (status !== 200) expect(after).toEqual(before);
  });

  // Not a regression by itself: main takes no account lock around a message list's warm-up either.
  it("2441 confirm waiting for a message list's warm-up write, receipt expired during the wait: 410", async () => {
    const w = await world();
    const mine = await receiptFor(w, w.v);
    await warmByAge(w);
    const holding = await parkAfterWrite(w, "warmed_up_at",
      (role) => s.send(role, "GET", `/v1/friendships/${w.id}/messages`, w.f));
    const before = await stored(w, "a");
    let skew = 0;
    const realNow = Date.now.bind(Date);
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + skew);
    const viewer = s.role("viewer");
    const pending = await s.park(viewer, () => confirm(viewer, w, w.v, mine), holding.role);
    skew = 61_000;
    await holding.release();
    expect((await holding.request.promise).statusCode).toBe(200);
    const reply = await pending.promise;
    expect({ status: reply.statusCode, body: reply.json() }).toEqual({ status: 410, body: { error: "receipt_expired" } });
    expect(await stored(w, "a")).toEqual(before);
  });

  it.each(["v1", "v2"] as const)("2442 %s GET paused after reading not-warmed; warming message and v3 ON commit: 200 with a valid state",
    async (version) => {
      const w = await world();
      await suite.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [w.id]);
      expect((await s.chat(w.id, w.v)).statusCode).toBe(201);
      const reached = latch(), release = latch();
      const original = warmup.warmedProjection;
      let read: boolean | undefined;
      vi.spyOn(warmup, "warmedProjection").mockImplementation(async (...args) => {
        const warmed = await original(...args);
        if (read !== undefined || args[1] !== w.id) return warmed;
        read = warmed;
        reached.resolve();
        await release.promise;
        return warmed;
      });
      const [viewer, writer] = [s.role("viewer"), s.role("writer")];
      const get = s.start(() => s.send(viewer, "GET", path(version, w.id), w.v));
      await reached.promise;
      expect(read).toBe(false);
      const writes = s.start(async () => {
        const message = await s.chat(w.id, w.f, writer);
        const on = await s.send(writer, "PUT", path("v3", w.id), w.v, { friendshipId: w.id, enabled: true, writer: randomUUID(),
          op: randomUUID(), writeSeq: 1, base: 0, era: suite.config.CONSENT_ERA });
        return [message.statusCode, on.statusCode];
      });
      try {
        // Keyed: both commit while GET is paused. On main they wait for GET's account lock, and commit after it.
        await s.until("the writes committed or waiting for the GET", async () =>
          writes.done || (await s.blockedBackends(writer, viewer)).length > 0);
      } finally {
        release.resolve();
      }
      const reply = await get.promise;
      expect(await writes.promise).toEqual([201, 200]);
      expect({ status: reply.statusCode, body: reply.statusCode === 200 ? "state" : reply.json() }).toEqual({ status: 200, body: "state" });
      const schema = version === "v1" ? CallConsentState : CallConsentOffer;
      expect(schema.safeParse(reply.json()).success).toBe(true);
    });

  // Every queued consent.updated offer for V of this friendship.
  function queuedOffers(w: World) {
    const receipts: string[] = [];
    const original = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, accounts, body, authorize, offer, echo) {
      if (body.type === "consent.updated" && body.state.friendshipId === w.id && accounts.includes(w.v.accountId) && offer) {
        receipts.push(offer.receipt);
      }
      return original.call(this, accounts, body, authorize, offer, echo);
    });
    return receipts;
  }
  const generationOf = (w: World, receipt: string) => openReceipt(receipt, w.v.accountId, w.id)?.generation;

  // V's confirm (generation 0 to 1) holds the friendship row of a friendship that is warm but not persisted.
  async function confirmingWorld() {
    const w = await world();
    const receipt = await receiptFor(w, w.v);
    await warmByAge(w);
    return { w, holding: await parkConfirm(w, w.v, "a", receipt) };
  }

  it.each(["returned offer", "queued event"] as const)(
    "2443 GET v2 waiting in the warm-up write behind V's confirm: the %s carries the new generation and confirms", async (which) => {
      const { w, holding } = await confirmingWorld();
      const events = queuedOffers(w);
      const viewer = s.role("viewer");
      const pending = await s.park(viewer, () => s.send(viewer, "GET", path("v2", w.id), w.v), holding.role);
      await holding.release();
      expect((await holding.request.promise).statusCode).toBe(200);
      const offer = CallConsentOffer.parse((await pending.promise).json());
      await s.until("the queued consent event", async () => events.length > 0);
      expect((await stored(w, "a")).generation).toBe("1");
      const receipt = which === "returned offer" ? offer.receipt : events[0]!;
      expect.soft(generationOf(w, receipt)).toBe("1");
      expect((await confirm(s.role("after"), w, w.v, receipt)).statusCode).toBe(200);
    });

  // Every caller of `warmUp` queues the same event; the sweep and the other member's message list stand for them.
  it.each(["the warm-up sweep", "F's message list"] as const)(
    "2443 %s waiting in the warm-up write behind V's confirm: the event carries the new generation and confirms", async (caller) => {
      const { w, holding } = await confirmingWorld();
      const events = queuedOffers(w);
      const warming = s.role("warming");
      await warming.app.ready();
      const services = { pool: warming.pool, config: suite.config, delivery: new Delivery(undefined) } as unknown as Services;
      const pending = await s.park(warming, async () => caller === "the warm-up sweep" ? warmEligibleFriendships(services)
        : void await s.send(warming, "GET", `/v1/friendships/${w.id}/messages`, w.f), holding.role);
      await holding.release();
      expect((await holding.request.promise).statusCode).toBe(200);
      await pending.promise;
      await s.until("the queued consent event", async () => events.length > 0);
      expect((await stored(w, "a")).generation).toBe("1");
      expect.soft(generationOf(w, events[0]!)).toBe("1");
      expect((await confirm(s.role("after"), w, w.v, events[0]!)).statusCode).toBe(200);
    });

  // The GET waits in the warm-up write and does NOT win the edge: a message list wins it, and V's confirm is queued before the GET.
  it("2443 GET v2 that loses the warm-up edge behind V's confirm: the offer carries the new generation and confirms", async () => {
    const w = await world();
    const mine = await receiptFor(w, w.v);
    await warmByAge(w);
    const holding = await parkAfterWrite(w, "warmed_up_at",
      (role) => s.send(role, "GET", `/v1/friendships/${w.id}/messages`, w.f));
    const [confirming, viewer] = [s.role("confirming"), s.role("viewer")];
    const first = await s.park(confirming, () => confirm(confirming, w, w.v, mine), holding.role);
    const second = await s.park(viewer, () => s.send(viewer, "GET", path("v2", w.id), w.v), confirming);
    await holding.release();
    expect((await first.promise).statusCode).toBe(200);
    const offer = CallConsentOffer.parse((await second.promise).json());
    expect.soft(generationOf(w, offer.receipt)).toBe("1");
    expect((await confirm(s.role("after"), w, w.v, offer.receipt)).statusCode).toBe(200);
  });

  // F-T-029-2481: warm by the projection with the edge not saved, and F's receipt (side b) from before the pair was warm. A held
  // friendship row parks the warm-up write, the last wait of the GET.
  async function parkedAtWarmUp() {
    const w = await world();
    const receipt = await receiptFor(w, w.f);
    await warmByAge(w);
    const gate = s.role("gate");
    const held = await s.hold(gate, [["SELECT 1 FROM friendships WHERE id = $1 FOR NO KEY UPDATE", [w.id]]]);
    return { w, receipt, gate, held };
  }

  it.each(["v1", "v2"] as const)("2481 %s GET waiting in the warm-up write shows V's v3 ON that commits during the wait", async (version) => {
    const { w, gate, held } = await parkedAtWarmUp();
    const viewer = s.role("viewer");
    const get = await s.park(viewer, () => s.send(viewer, "GET", path(version, w.id), w.v), gate);
    const on = await s.send(s.role("writer"), "PUT", path("v3", w.id), w.v, { friendshipId: w.id, enabled: true,
      writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: suite.config.CONSENT_ERA });
    expect(on.statusCode).toBe(200);
    expect(get.done).toBe(false);
    await held.release();
    const reply = await get.promise;
    expect(reply.statusCode).toBe(200);
    expect(reply.json()).toMatchObject({ mine: true, mutual: false, warmedUp: true });
  });

  it("2481 F's warm event carries the generation of F's confirm that commits during the warm-up write's wait", async () => {
    const { w, receipt, gate, held } = await parkedAtWarmUp();
    const receipts: string[] = [];
    const original = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, accounts, body, authorize, offer, echo) {
      if (body.type === "consent.updated" && accounts.includes(w.f.accountId) && offer) receipts.push(offer.receipt);
      return original.call(this, accounts, body, authorize, offer, echo);
    });
    const [confirming, viewer] = [s.role("confirming"), s.role("viewer")];
    const confirmed = await s.park(confirming, () => confirm(confirming, w, w.f, receipt), gate);
    const get = await s.park(viewer, () => s.send(viewer, "GET", path("v2", w.id), w.v), confirming);
    await held.release();
    expect((await confirmed.promise).statusCode).toBe(200);
    expect((await get.promise).statusCode).toBe(200);
    await s.until("F's warm event", async () => receipts.length > 0);
    expect(receipts.map((value) => openReceipt(value, w.f.accountId, w.id)?.generation)).toEqual(["1"]);
  });

  // The legacy PUT reads the friendship and the toggles before some of its waits. That is safe only because it holds P EXCLUSIVE:
  // nothing that could change those facts (a confirm, a v3 write) gets past the pair keys until it commits.
  it("legacy PUT waiting in the warm-up write holds off V's confirm and F's v3 write at the pair keys", async () => {
    const w = await world();
    const mine = await receiptFor(w, w.v);
    await warmByAge(w);
    const [gate, viewer, confirming, writer] = [s.role("gate"), s.role("viewer"), s.role("confirming"), s.role("writer")];
    const held = await s.hold(gate, [["SELECT 1 FROM friendships WHERE id = $1 FOR NO KEY UPDATE", [w.id]]]);
    const put = await s.park(viewer, () => s.send(viewer, "PUT", path("v2", w.id), w.v, { friendshipId: w.id, enabled: true }), gate);
    const write = await s.park(writer, () => s.send(writer, "PUT", path("v3", w.id), w.f, { friendshipId: w.id, enabled: true,
      writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: suite.config.CONSENT_ERA }), viewer);
    const confirmation = await s.park(confirming, () => confirm(confirming, w, w.v, mine), viewer);
    expect(await waitEvents(writer)).toEqual(["advisory"]);
    expect(await waitEvents(confirming)).toEqual(["advisory"]);
    await held.release();
    const offer = CallConsentOffer.parse((await put.promise).json());
    expect(offer).toMatchObject({ mine: true, mutual: false, warmedUp: true });
    expect(generationOf(w, offer.receipt)).toBe("0");
    expect((await confirmation.promise).statusCode).toBe(200);
    await write.promise; // its own two-second budget decides its status; only its wait matters here
  });
  const waitEvents = async (role: Role) => (await suite.pool.query<{ event: string }>(
    "SELECT wait_event AS event FROM pg_stat_activity WHERE application_name = $1 AND wait_event_type = 'Lock'", [role.appName]))
    .rows.map((row) => row.event);

  // Privacy: with V OFF, F's toggle is private. V's GET and confirm answer the same, and wait the same, whichever way it is being
  // set by a request of F that is in flight (a legacy PUT, a v3 write, a confirm holding the friendship row).
  const GENERATED = new Set(["friendshipId", "receipt", "era"]);
  const shape = (reply: { statusCode: number; json: () => object }) => ({ status: reply.statusCode,
    body: Object.fromEntries(Object.entries(reply.json()).filter(([key]) => !GENERATED.has(key))) });
  type Park = (w: World, on: boolean) => Promise<Role>;
  const fPut: Park = async (w, on) => {
    const [gate, friend] = [s.role("gate"), s.role("friend")];
    await s.hold(gate, ["LOCK TABLE consents IN ACCESS EXCLUSIVE MODE"]);
    await s.park(friend, () => s.send(friend, "PUT", path("v1", w.id), w.f, { friendshipId: w.id, enabled: on }), gate);
    return friend;
  };
  const fWrite: Park = async (w, on) => {
    const [gate, friend] = [s.role("gate"), s.role("friend")];
    await s.hold(gate, ["LOCK TABLE consent_ops IN SHARE ROW EXCLUSIVE MODE"]);
    await s.park(friend, () => s.send(friend, "PUT", path("v3", w.id), w.f, { friendshipId: w.id, enabled: on,
      writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: suite.config.CONSENT_ERA }), gate);
    return friend;
  };
  const fConfirm: Park = async (w, on) => {
    await s.send(s.role("setup"), "PUT", path("v1", w.id), w.f, { friendshipId: w.id, enabled: on });
    return (await parkConfirm(w, w.f, "b", await receiptFor(w, w.f))).role;
  };
  it.each([
    { name: "legacy PUT", park: fPut, confirmWaits: true, getWaits: true },
    { name: "v3 write", park: fWrite, confirmWaits: false, getWaits: false },
    { name: "confirm", park: fConfirm, confirmWaits: true, getWaits: false },
  ])("privacy: V OFF waits and answers the same whether F's $name sets F ON or OFF", async ({ park, confirmWaits, getWaits }) => {
    const seen = [];
    for (const on of [false, true]) {
      const [v, f] = await s.users(2);
      const w = { id: await s.callEnabled(v!, f!, []), v: v!, f: f! };
      const mine = await receiptFor(w, w.v);
      const friend = await park(w, on);
      const [reader, confirming] = [s.role("reader"), s.role("confirming")];
      const get = await s.observe(reader, friend, () => s.send(reader, "GET", path("v2", w.id), w.v), undefined, 1_500);
      const posted = await s.observe(confirming, friend, () => confirm(confirming, w, w.v, mine), undefined, 1_500);
      expect([get.kind, posted.kind]).toEqual([getWaits ? "coupled" : "completed", confirmWaits ? "coupled" : "completed"]);
      await s.finish(); // releases F, so V's waiting requests finish
      seen.push([get.kind === "completed" ? shape(await get.response) : get.kind,
        posted.kind === "completed" ? shape(await posted.response) : posted.kind]);
      s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true });
    }
    expect(seen[1]).toEqual(seen[0]);
  });

  it("privacy: V OFF gets the same GET v1, GET v2 and confirm replies whether F is ON or OFF", async () => {
    const seen = [];
    for (const on of [false, true]) {
      const [v, f] = await s.users(2);
      const w = { id: await s.callEnabled(v!, f!, on ? [f!] : []), v: v!, f: f! };
      const replies = [await s.send(s.role("viewer"), "GET", path("v1", w.id), w.v),
        await s.send(s.role("viewer"), "GET", path("v2", w.id), w.v)];
      replies.push(await confirm(s.role("viewer"), w, w.v, CallConsentOffer.parse(replies[1]!.json()).receipt));
      seen.push(replies.map(shape));
    }
    expect(seen[0]!.map((reply) => reply.status)).toEqual([200, 200, 200]);
    expect(seen[1]).toEqual(seen[0]);
  });
});
