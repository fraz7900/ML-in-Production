// S5d-2 review stress: four accounts, every membership and pair route at once, both directions, rotated ids. Green at the head.
// Copy to services/backend/src/ and run with YAARIAN_DB_TESTS=1. Asserts no 5xx (a 40P01 surfaces as 500) and the block invariants.
import { afterAll, beforeAll, expect, it } from "vitest";
import { PairLockScenario, idleMedia, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const ROUNDS = 12;
const rooms = new Map<string, { nonce: string; sid: string }>();
const media: Media = { ...idleMedia, probe: async (id) => rooms.get(id) ?? null,
  open: async (id, nonce) => { rooms.set(id, { nonce, sid: `RM_${id}` }); return `RM_${id}`; } };

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
beforeAll(async () => { if (!skipDbTests) suite = await isolatedDatabase(); });
afterAll(async () => { await suite?.close(); });

it.skipIf(skipDbTests)("no 5xx and no lost exclusion across overlapping pairs", async () => {
  const s = new PairLockScenario(suite, {}, media);
  const seen = new Map<string, number>();
  const failures: string[] = [];
  try {
    for (let round = 0; round < ROUNDS; round++) {
      const users = await s.users(4);
      const [a, b, c, d] = [0, 1, 2, 3].map((k) => users[(round % 2 ? 3 - k + round : k + round) % 4]!) as [User, User, User, User];
      const ab = await s.callEnabled(a, b);
      const bc = await s.callEnabled(b, c);
      const ca = await s.callEnabled(c, a);
      const made = await s.send(s.role("setup"), "POST", "/v1/calls", a, { friendshipId: ab });
      const callId = made.json<{ id: string }>().id;
      const accepted = await s.send(s.role("setup"), "POST", `/v1/calls/${callId}/actions`, b, { callId, action: "accept" });
      expect([made.statusCode, accepted.statusCode]).toEqual([201, 200]);
      const sent = await s.send(s.role("setup"), "POST", "/v1/friend-requests", d, { to: a.accountId, introPromptId: "new_here" });
      const requestId = sent.json<{ id: string }>().id;
      const consent = (id: string, who: User, enabled: boolean) => ["PUT", `/v1/friendships/${id}/call-consent`, who, { friendshipId: id, enabled }] as const;
      const report = (who: User, target: User) => ["POST", "/v1/reports", who, { targetAccountId: target.accountId, context: "profile", category: "harassment" }] as const;
      const settings = (who: User) => ["PUT", "/v1/me/call-settings", who, { receiveCalls: true, quietHours: null }] as const;
      const work = [
        ["POST", "/v1/blocks", a, { accountId: b.accountId }], ["POST", "/v1/blocks", b, { accountId: a.accountId }],
        ["POST", "/v1/blocks", c, { accountId: b.accountId }], ["POST", "/v1/blocks", d, { accountId: c.accountId }],
        ["POST", `/v1/friend-requests/${requestId}/actions`, a, { requestId, action: "accept" }],
        ["POST", `/v1/friend-requests/${requestId}/actions`, d, { requestId, action: "cancel" }],
        ["POST", "/v1/friend-requests", b, { to: d.accountId, introPromptId: "new_here" }],
        ["POST", "/v1/friend-requests", d, { to: b.accountId, introPromptId: "new_here" }],
        report(a, b), report(b, a), report(c, a), report(b, c),
        ["POST", `/v1/calls/${callId}/token`, a, undefined], ["POST", `/v1/calls/${callId}/token`, b, undefined],
        ["POST", "/v1/calls", c, { friendshipId: ca }], ["POST", "/v1/calls", b, { friendshipId: bc }],
        consent(ab, a, false), consent(ca, a, true), consent(bc, c, false),
        settings(a), settings(b), settings(c),
        ["POST", `/v1/friendships/${ca}/messages`, a, { friendshipId: ca, text: "hi" }],
        ["POST", `/v1/friendships/${bc}/messages`, c, { friendshipId: bc, text: "hi" }],
      ] as ReadonlyArray<readonly ["POST" | "PUT", string, User, object | undefined]>;
      const order = work.map((entry, k) => ({ entry, key: (k * 7 + round * 5) % work.length })).sort((x, y) => x.key - y.key);
      await Promise.all(order.map(async ({ entry: [method, url, who, body] }, k) => {
        const reply = await s.send(s.role(`w${k % 4}`), method, url, who, body);
        const key = `${method} ${url.replace(/\/[a-z]+_[^/]+/g, "/:id")} ${reply.statusCode}`;
        seen.set(key, (seen.get(key) ?? 0) + 1);
        if (reply.statusCode >= 500) failures.push(`round ${round}: ${key}`);
      }));
      const broken = await suite.pool.query(`SELECT 'friends' AS what FROM blocks b JOIN friendships f ON f.removed_at IS NULL
          AND f.account_a = LEAST(b.blocker, b.target) AND f.account_b = GREATEST(b.blocker, b.target)
        UNION ALL SELECT 'pending' FROM blocks b JOIN friend_requests r ON r.status = 'pending'
          AND ((r.sender = b.blocker AND r.recipient = b.target) OR (r.sender = b.target AND r.recipient = b.blocker))
        UNION ALL SELECT 'call' FROM blocks b JOIN calls c ON c.state IN ('ringing','accepted')
          AND ((c.caller = b.blocker AND c.callee = b.target) OR (c.caller = b.target AND c.callee = b.blocker))`);
      expect(broken.rows).toEqual([]);
    }
  } finally {
    process.stdout.write(`${[...seen].sort().map(([k, n]) => `${k} x${n}`).join("\n")}\n`);
    await s.finish();
  }
  expect(failures).toEqual([]);
}, 110_000);
