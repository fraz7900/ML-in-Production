import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { Delivery } from "./delivery.js";
import { PairLockScenario, type Suite, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("voice friend-request prompt", () => {
  let suite: Suite;
  let scenario: PairLockScenario;

  beforeAll(async () => { suite = await isolatedDatabase(); });
  afterAll(async () => { await suite?.close(); });
  afterEach(async () => {
    vi.restoreAllMocks();
    await scenario?.finish();
  });

  function start(callsEnabled: boolean) {
    scenario = new PairLockScenario(suite, { FRIEND_CALLS_ENABLED: callsEnabled });
    return scenario;
  }

  function request(from: User, to: string, introPromptId = "voice_later") {
    return scenario.send(scenario.role("sender"), "POST", "/v1/friend-requests", from, { to, introPromptId });
  }

  it("refuses voice without a row, event or push and still delivers an ordinary question with calls off", async () => {
    const [sender, recipient, other] = await start(false).users(3);
    const events = vi.spyOn(Delivery.prototype, "event");
    const pushes = vi.spyOn(Delivery.prototype, "standard");

    const denied = await request(sender!, recipient!.accountId);
    expect.soft(denied.statusCode).toBe(400);
    expect.soft(denied.json()).toEqual({ error: "invalid_request" });
    const stored = await suite.pool.query("SELECT id FROM friend_requests WHERE sender = $1 AND recipient = $2",
      [sender!.accountId, recipient!.accountId]);
    expect.soft(stored.rows).toHaveLength(0);

    const allowed = await request(other!, recipient!.accountId, "ask_tea");
    expect(allowed.statusCode).toBe(201);
    // Recipient delivery is FIFO. Once the ordinary request reaches push dispatch, both earlier jobs would have run.
    const { id } = allowed.json<{ id: string }>();
    await expect.poll(() => {
      const ordinaryEvent = events.mock.calls.findIndex(([, body]) =>
        body.type === "friend.request.received" && body.request.id === id);
      const ordinaryEventOrder = events.mock.invocationCallOrder[ordinaryEvent];
      return ordinaryEventOrder !== undefined && pushes.mock.calls.some(([account, body], index) =>
        account === recipient!.accountId && body.kind === "friend.request.received" &&
        pushes.mock.invocationCallOrder[index]! > ordinaryEventOrder);
    }).toBe(true);
    const requestEvents = events.mock.calls.flatMap(([accounts, body]) =>
      accounts.includes(recipient!.accountId) && body.type === "friend.request.received" ? [body.request] : []);
    expect.soft(requestEvents).toEqual([allowed.json()]);
    expect(pushes.mock.calls.filter(([account, body]) =>
      account === recipient!.accountId && body.kind === "friend.request.received")).toHaveLength(1);
  });

  it("keeps 404 for a missing recipient or one who blocked the sender with calls off", async () => {
    const [sender, recipient] = await start(false).users(2);
    const blocked = await scenario.send(scenario.role("setup"), "POST", "/v1/blocks", recipient!,
      { accountId: sender!.accountId });
    expect(blocked.statusCode).toBe(204);

    for (const target of [newOpaqueId("acct"), recipient!.accountId]) {
      const denied = await request(sender!, target);
      expect(denied.statusCode).toBe(404);
      expect(denied.json()).toEqual({ error: "not_found" });
    }
  });

  it("refuses the voice prompt before checking for an existing friendship with calls off", async () => {
    const [sender, recipient] = await start(false).users(2);
    await scenario.befriend(sender!, recipient!);

    const denied = await request(sender!, recipient!.accountId);
    expect(denied.statusCode).toBe(400);
    expect(denied.json()).toEqual({ error: "invalid_request" });
  });

  it("accepts the voice prompt with calls on", async () => {
    const [sender, recipient] = await start(true).users(2);

    const allowed = await request(sender!, recipient!.accountId);
    expect(allowed.statusCode).toBe(201);
    expect(allowed.json()).toMatchObject({ introPromptId: "voice_later" });
  });
});
