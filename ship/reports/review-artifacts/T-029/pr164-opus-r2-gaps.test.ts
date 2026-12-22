// PR #164 (T-029 S5b) Opus round 2: two schedules of the last-wait rule that no test of the PR runs. Green at 26efbb2.
//  - T is red on the mutant getTogglesFirst (GET reads the toggles before the warm-up write, its last wait).
//  - B is red on the mutant warmEventStaleB (side b's warm event is minted on the row read before the wait).
import { randomUUID } from "node:crypto";

import { CallConsentOffer } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { openReceipt } from "./consent/receipts.js";
import { Delivery } from "./delivery.js";
import { PairLockScenario, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (version: string, id: string) => `/${version}/friendships/${id}/call-consent`;

describe.skipIf(skipDbTests)("PR164 opus r2 gaps", { timeout: 60_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 20_000);
  afterAll(async () => { await suite?.close(); }, 20_000);
  beforeEach(() => { s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }); });
  afterEach(async () => { await s.finish(); vi.restoreAllMocks(); });

  // Warm by age, the edge not saved. `receipt` is F's (side b), taken before the pair is warm.
  async function world() {
    const [v, f] = await s.users(2) as [User, User];
    const id = await s.befriend(v, f);
    const { receipt } = CallConsentOffer.parse((await s.send(s.role("setup"), "GET", path("v2", id), f)).json());
    await suite.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
    for (const who of [v, f]) await suite.pool.query("INSERT INTO messages VALUES ($1,$2,$3,'hi',now())", [`msg_${randomUUID()}`, id, who.accountId]);
    const gate = s.role("gate");
    const held = await s.hold(gate, [["SELECT 1 FROM friendships WHERE id = $1 FOR NO KEY UPDATE", [id]]]);
    return { v, f, id, receipt, gate, held };
  }

  it.each(["v1", "v2"])("T %s GET waiting in the warm-up write shows V's v3 ON that commits during the wait", async (version) => {
    const { v, id, gate, held } = await world();
    const viewer = s.role("viewer");
    const get = await s.park(viewer, () => s.send(viewer, "GET", path(version, id), v), gate);
    const on = await s.send(s.role("writer"), "PUT", path("v3", id), v, { friendshipId: id, enabled: true, writer: randomUUID(),
      op: randomUUID(), writeSeq: 1, base: 0, era: suite.config.CONSENT_ERA });
    expect(on.statusCode).toBe(200);
    expect(get.done).toBe(false);
    await held.release();
    const reply = await get.promise;
    expect(reply.statusCode).toBe(200);
    expect(reply.json()).toMatchObject({ mine: true, mutual: false, warmedUp: true });
  });

  it("B F's warm event carries the generation of F's confirm that commits during the warm-up write's wait", async () => {
    const { v, f, id, receipt, gate, held } = await world();
    const receipts: string[] = [];
    const original = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, accounts, body, authorize, offer, echo) {
      if (body.type === "consent.updated" && accounts.includes(f.accountId) && offer) receipts.push(offer.receipt);
      return original.call(this, accounts, body, authorize, offer, echo);
    });
    const [confirming, viewer] = [s.role("confirming"), s.role("viewer")];
    const confirmed = await s.park(confirming, () => s.send(confirming, "POST", `${path("v2", id)}/confirm`, f, { receipt }), gate);
    const get = await s.park(viewer, () => s.send(viewer, "GET", path("v2", id), v), confirming);
    await held.release();
    expect((await confirmed.promise).statusCode).toBe(200);
    expect((await get.promise).statusCode).toBe(200);
    await s.until("F's warm event", async () => receipts.length > 0);
    expect(receipts.map((value) => openReceipt(value, f.accountId, id)?.generation)).toEqual(["1"]);
  });
});
