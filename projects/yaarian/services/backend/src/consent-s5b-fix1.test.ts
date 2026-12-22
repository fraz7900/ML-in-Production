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

  it("2443 GET v2 waiting in the warm-up write behind V's confirm: the offer and the event carry the new generation", async () => {
    const { w, holding } = await confirmingWorld();
    const events = queuedOffers(w);
    const viewer = s.role("viewer");
    const pending = await s.park(viewer, () => s.send(viewer, "GET", path("v2", w.id), w.v), holding.role);
    await holding.release();
    expect((await holding.request.promise).statusCode).toBe(200);
    const offer = CallConsentOffer.parse((await pending.promise).json());
    await s.until("the queued consent event", async () => events.length > 0);
    expect((await stored(w, "a")).generation).toBe("1");
    expect({ reply: generationOf(w, offer.receipt), event: generationOf(w, events[0]!) }).toEqual({ reply: "1", event: "1" });
    expect((await confirm(s.role("after"), w, w.v, offer.receipt)).statusCode).toBe(200);
  });

  it("2443 the warm-up sweep waiting in the warm-up write behind V's confirm: the event carries the new generation", async () => {
    const { w, holding } = await confirmingWorld();
    const events = queuedOffers(w);
    const sweeper = s.role("sweeper");
    await sweeper.app.ready();
    const services = { pool: sweeper.pool, config: suite.config, delivery: new Delivery(undefined) } as unknown as Services;
    const sweep = await s.park(sweeper, () => warmEligibleFriendships(services), holding.role);
    await holding.release();
    expect((await holding.request.promise).statusCode).toBe(200);
    await sweep.promise;
    await s.until("the queued consent event", async () => events.length > 0);
    expect((await stored(w, "a")).generation).toBe("1");
    expect({ event: generationOf(w, events[0]!) }).toEqual({ event: "1" });
    expect((await confirm(s.role("after"), w, w.v, events[0]!)).statusCode).toBe(200);
  });
});
