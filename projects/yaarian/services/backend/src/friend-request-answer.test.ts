// T-055 P1 (F-T-055-153): POST /v1/friend-requests/:id/actions answers with FriendRequestAnswer.
// On accept, it returns the new friendship built by the same view as GET /v1/friendships (from INSERT ... RETURNING).
import { FriendRequest, FriendRequestAnswer, Friendship, newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, type Suite } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const ALLOWED_FRIENDSHIP_KEYS = new Set(["id", "friend", "friendHandle", "since", "opener"]);

describe.skipIf(skipDbTests)("T-055 P1 accept answer carries friendship (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  async function sendRequest(from: Awaited<ReturnType<PairLockScenario["users"]>>[0], to: string, introPromptId: string) {
    const sent = await s.send(s.role("setup"), "POST", "/v1/friend-requests", from, { to, introPromptId });
    expect(sent.statusCode).toBe(201);
    return FriendRequest.parse(sent.json());
  }

  async function accept(by: Awaited<ReturnType<PairLockScenario["users"]>>[0], requestId: string) {
    return s.send(s.role("actor"), "POST", `/v1/friend-requests/${requestId}/actions`, by, { requestId, action: "accept" });
  }

  it.each(["new_here", "ask_tea"])("accept (%s): returns friendship equal field-by-field to GET /v1/friendships with no extra keys", async (promptId) => {
    const [sender, recipient] = await s.users(2);
    const req = await sendRequest(sender!, recipient!.accountId, promptId);

    const reply = await accept(recipient!, req.id);
    expect(reply.statusCode).toBe(200);
    const raw = reply.json<Record<string, unknown>>();
    const answer = FriendRequestAnswer.parse(raw);
    expect(answer.status).toBe("accepted");
    expect(answer.friendship).toBeDefined();

    // No extra fields beyond what the list exposes (no warm-up, consent, or account status).
    const rawFriendship = raw.friendship as Record<string, unknown>;
    expect(Object.keys(rawFriendship).every((key) => ALLOWED_FRIENDSHIP_KEYS.has(key))).toBe(true);

    const list = await s.send(s.role("viewer"), "GET", "/v1/friendships", recipient!);
    expect(list.statusCode).toBe(200);
    const listed = list.json<{ items: unknown[] }>().items.map((item) => Friendship.parse(item));
    expect(listed).toHaveLength(1);
    expect(answer.friendship).toEqual(listed[0]);
    if (promptId === "new_here") expect(answer.friendship!.opener).toBeUndefined();
    else expect(answer.friendship!.opener).toEqual({ askedBy: sender!.accountId, introPromptId: promptId });
  });

  it("with 201 older friendships, the capped list omits the new one while accept still returns it", async () => {
    const [sender, recipient] = await s.users(2);
    const req = await sendRequest(sender!, recipient!.accountId, "ask_tea");
    const olderIds = Array.from({ length: 201 }, () => newOpaqueId("acct"));
    const now = Date.now();
    // Insert 201 active older accounts and friendships directly so the list cap (200 oldest-first) drops the new one.
    for (let i = 0; i < olderIds.length; i += 1) {
      const id = olderIds[i]!;
      const handle = `old_${String(i).padStart(3, "0")}`;
      const since = new Date(now - (300 - i) * 60_000).toISOString();
      const [a, b] = recipient!.accountId < id ? [recipient!.accountId, id] : [id, recipient!.accountId];
      await suite.pool.query(
        "INSERT INTO accounts (id, handle, terms_version, status, declared_adult) VALUES ($1, $2, '2026-01-01', 'active', true)",
        [id, handle],
      );
      await suite.pool.query(
        "INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1, $2, $3, $4)",
        [newOpaqueId("fshp"), a, b, since],
      );
    }

    const reply = await accept(recipient!, req.id);
    expect(reply.statusCode).toBe(200);
    const answer = FriendRequestAnswer.parse(reply.json());
    expect(answer.friendship).toBeDefined();
    expect(answer.friendship!.friend).toBe(sender!.accountId);

    const list = await s.send(s.role("viewer"), "GET", "/v1/friendships", recipient!);
    const items = list.json<{ items: Array<{ id: string }> }>().items;
    expect(items).toHaveLength(200);
    expect(items.some((item) => item.id === answer.friendship!.id)).toBe(false);
  });

  it("decline and cancel carry no friendship key at all", async () => {
    const [s1, r1, s2, r2] = await s.users(4);
    const req1 = await sendRequest(s1!, r1!.accountId, "new_here");
    const req2 = await sendRequest(s2!, r2!.accountId, "ask_tea");

    const declined = await s.send(s.role("actor"), "POST", `/v1/friend-requests/${req1.id}/actions`, r1!, { requestId: req1.id, action: "decline" });
    expect(declined.statusCode).toBe(200);
    const declinedRaw = declined.json<Record<string, unknown>>();
    expect("friendship" in declinedRaw).toBe(false);
    expect(FriendRequestAnswer.parse(declinedRaw).status).toBe("declined");

    const cancelled = await s.send(s.role("actor"), "POST", `/v1/friend-requests/${req2.id}/actions`, s2!, { requestId: req2.id, action: "cancel" });
    expect(cancelled.statusCode).toBe(200);
    const cancelledRaw = cancelled.json<Record<string, unknown>>();
    expect("friendship" in cancelledRaw).toBe(false);
    expect(FriendRequestAnswer.parse(cancelledRaw).status).toBe("cancelled");
  });

  it("accepting twice stays 409 conflict with no friendship", async () => {
    const [sender, recipient] = await s.users(2);
    const req = await sendRequest(sender!, recipient!.accountId, "new_here");
    const first = await accept(recipient!, req.id);
    expect(first.statusCode).toBe(200);
    const second = await accept(recipient!, req.id);
    expect(second.statusCode).toBe(409);
    expect("friendship" in second.json<Record<string, unknown>>()).toBe(false);
  });

  it("a rolled-back accept answers with no friendship and persists nothing", async () => {
    const [sender, recipient] = await s.users(2);
    const req = await sendRequest(sender!, recipient!.accountId, "ask_tea");
    // Force the transaction to fail on commit via a deferred trigger that raises when friendships are inserted.
    await suite.pool.query(`
      CREATE OR REPLACE FUNCTION fail_p1_accept() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN RAISE EXCEPTION 'forced_commit_failure'; END $$;
    `);
    await suite.pool.query(`
      CREATE CONSTRAINT TRIGGER trig_fail_p1_accept AFTER INSERT ON friendships
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fail_p1_accept();
    `);
    try {
      const reply = await accept(recipient!, req.id);
      expect(reply.statusCode).toBeGreaterThanOrEqual(500);
      expect("friendship" in reply.json<Record<string, unknown>>()).toBe(false);
      const count = await suite.pool.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM friendships WHERE account_a = $1 OR account_b = $1",
        [recipient!.accountId],
      );
      expect(Number(count.rows[0]!.count)).toBe(0);
    } finally {
      await suite.pool.query("DROP TRIGGER IF EXISTS trig_fail_p1_accept ON friendships");
      await suite.pool.query("DROP FUNCTION IF EXISTS fail_p1_accept()");
    }
  });

  it("280/290: accept answer since equals the friendships.since column stored in the database", async () => {
    const [sender, recipient] = await s.users(2);
    const req = await sendRequest(sender!, recipient!.accountId, "ask_tea");
    const reply = await accept(recipient!, req.id);
    expect(reply.statusCode).toBe(200);
    const answer = FriendRequestAnswer.parse(reply.json());
    const stored = await suite.pool.query<{ since: Date }>(
      "SELECT since FROM friendships WHERE id = $1",
      [answer.friendship!.id],
    );
    expect(stored.rows).toHaveLength(1);
    expect(answer.friendship!.since).toBe(stored.rows[0]!.since.toISOString());
  });
});
