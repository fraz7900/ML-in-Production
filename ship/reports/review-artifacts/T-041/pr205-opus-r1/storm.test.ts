// Real HTTP storm: 5 people, all friends, ring/accept/decline/cancel/end/token/consent off+on/sweep/clean-up/block at random.
// Copy to services/backend/src. The rate limiter is bypassed below. Looks for 40P01, unexpected 5xx, two live calls, lockout.
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { expireRingingCalls, reconcileAcceptedCalls } from "./calls/routes.js";
import { RateLimiter } from "./limits.js";
import { PairLockScenario, type Suite, type User } from "./pair-lock-harness.js";
import { retryRoomCleanup, type Media } from "./rooms/media.js";
import { isolatedDatabase } from "./test-db.js";

let suite: Suite;
beforeAll(async () => { vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined); suite = await isolatedDatabase(); }, 30_000);
afterAll(async () => { await suite?.close(); }, 30_000);
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;

it("storm", async () => {
  const rooms = new Map<string, { nonce: string; sid: string }>();
  const media: Media = {
    probe: async (id) => { await nap(Math.random() * 5); return rooms.get(id) ?? null; },
    open: async (id, nonce) => { await nap(Math.random() * 5); const sid = `RM_${id}`; rooms.set(id, { nonce, sid }); return sid; },
    occupied: async () => Math.random() < 0.3, close: async (id) => { await nap(Math.random() * 10); rooms.delete(id); },
    rooms: async () => [], participants: async () => [], remove: async () => undefined,
  };
  const s = new PairLockScenario(suite, {}, media);
  const users = await s.users(5);
  const pairs: Array<{ id: string; a: User; b: User; gone: boolean }> = [];
  for (let i = 0; i < 5; i++) for (let j = i + 1; j < 5; j++) pairs.push({ id: await s.callEnabled(users[i]!, users[j]!), a: users[i]!, b: users[j]!, gone: false });
  const errors: Record<string, number> = {};
  const replies: Record<string, number> = {};
  const roles = Array.from({ length: 10 }, (_, i) => s.role(`w${i}`));
  for (const role of roles) {
    role.pool.on("connect", (client) => {
      const c = client as unknown as { query: (...a: unknown[]) => unknown };
      const original = c.query.bind(c);
      c.query = (...args: unknown[]) => {
        const out = original(...args);
        if (out instanceof Promise) out.catch((e: { code?: string; constraint?: string; message: string }) => {
          const key = `${e.code ?? e.message}:${e.constraint ?? ""}`; errors[key] = (errors[key] ?? 0) + 1;
        });
        return out;
      };
    });
  }
  const svc = { pool: roles[0]!.pool, config: { ...suite.config }, media, warnRoomCleanup: () => undefined,
    delivery: { event: async () => undefined, standard: () => undefined, voip: () => undefined } } as never;
  const until = Date.now() + 25_000;
  let twice = 0;
  const tally = (what: string, r: { statusCode: number; body: string }) => {
    const k = `${what}:${r.statusCode}:${r.statusCode >= 400 ? r.body : ""}`; replies[k] = (replies[k] ?? 0) + 1;
  };
  const live = async () => (await suite.pool.query<{ id: string; caller: string; callee: string; state: string }>(
    "SELECT id, caller, callee, state FROM calls WHERE state IN ('ringing','accepted')")).rows;
  const by = new Map(users.map((u) => [u.accountId as string, u]));
  await Promise.all(roles.map(async (role, n) => {
    while (Date.now() < until) {
      if (n === 0) { await expireRingingCalls(svc); await reconcileAcceptedCalls(svc); await retryRoomCleanup(svc); await nap(20); continue; }
      if (n === 1) {
        const people = (await live()).flatMap((r) => [r.caller, r.callee]);
        if (new Set(people).size !== people.length) twice += 1;
        await nap(2); continue;
      }
      const p = pick(pairs);
      const dice = Math.random();
      if (dice < 0.45) {
        tally("ring", await s.send(role, "POST", "/v1/calls", pick([p.a, p.b]), { friendshipId: p.id }));
      } else if (dice < 0.9) {
        const rows = await live();
        if (!rows.length) continue;
        const row = pick(rows);
        const action = pick(row.state === "ringing" ? ["accept", "accept", "decline", "cancel"] : ["end", "token"]);
        const me = by.get(action === "cancel" ? row.caller : action === "end" || action === "token" ? pick([row.caller, row.callee]) : row.callee)!;
        tally(action, action === "token" ? await s.send(role, "POST", `/v1/calls/${row.id}/token`, me)
          : await s.send(role, "POST", `/v1/calls/${row.id}/actions`, me, { callId: row.id, action }));
      } else if (dice < 0.97) {
        const me = pick([p.a, p.b]);
        for (const enabled of [false, true]) {
          tally(`consent-${enabled}`, await s.send(role, "PUT", `/v1/friendships/${p.id}/call-consent`, me, { friendshipId: p.id, enabled }));
        }
      } else if (pairs.filter((x) => x.gone).length < 3 && Date.now() > until - 12_000) {
        p.gone = true;
        tally("block", await s.send(role, "POST", "/v1/blocks", p.a, { accountId: p.b.accountId }));
      }
    }
  }));
  // Lockout: once every live call is ended, everybody can call each remaining friend.
  for (const row of await live()) {
    await s.send(roles[2]!, "POST", `/v1/calls/${row.id}/actions`, by.get(row.caller)!, { callId: row.id, action: row.state === "ringing" ? "cancel" : "end" });
  }
  await suite.pool.query("UPDATE calls SET created_at = created_at - interval '1 hour', ring_expires_at = ring_expires_at - interval '1 hour' WHERE state = 'ringing'");
  await expireRingingCalls(svc);
  const left = (await live()).length;
  const after: number[] = [];
  for (const p of pairs.filter((x) => !x.gone)) {
    for (const me of [p.a, p.b]) await s.send(roles[3]!, "PUT", `/v1/friendships/${p.id}/call-consent`, me, { friendshipId: p.id, enabled: true });
    const r = await s.send(roles[3]!, "POST", "/v1/calls", p.a, { friendshipId: p.id });
    after.push(r.statusCode);
    if (r.statusCode === 201) await s.send(roles[3]!, "POST", `/v1/calls/${r.json().id}/actions`, p.a, { callId: r.json().id, action: "cancel" });
  }
  console.log(JSON.stringify({ errors, replies, twice, left, after }, null, 1));
  await s.finish();
  expect({ twice, left, dead: errors["40P01:"] ?? 0, after: [...new Set(after)] }).toEqual({ twice: 0, left: 0, dead: 0, after: [201] });
}, 90_000);
