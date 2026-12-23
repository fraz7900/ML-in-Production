// Run inside src/ of a backend copy. Real HTTP races for "one live call per person".
// In m-clean both tests must pass; in m-no-constraint test 1 shows what the check in the code does alone;
// in m-no-code (both busy checks removed) both must pass on the constraint alone.
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { expireRingingCalls, reconcileAcceptedCalls } from "./calls/routes.js";
import { RateLimiter } from "./limits.js";
import { PairLockScenario, tableLock, type Suite, type User } from "./pair-lock-harness.js";
import { retryRoomCleanup, type Media } from "./rooms/media.js";
import { isolatedDatabase } from "./test-db.js";

let suite: Suite;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
  suite = await isolatedDatabase();
}, 30_000);
afterAll(async () => { await suite?.close(); }, 30_000);

const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(Math.random() * xs.length)]!;
const rooms = new Map<string, { nonce: string; sid: string }>();
const media: Media = {
  probe: async (id) => { await nap(Math.random() * 5); return rooms.get(id) ?? null; },
  open: async (id, nonce) => { await nap(Math.random() * 5); const sid = `RM_${id}`; rooms.set(id, { nonce, sid }); return sid; },
  occupied: async () => Math.random() < 0.3,
  close: async (id) => { await nap(Math.random() * 10); rooms.delete(id); },
  rooms: async () => [], participants: async () => [], remove: async () => undefined,
};
const live = async () => (await suite.pool.query<{ id: string; caller: string; callee: string; state: string }>(
  "SELECT id, caller, callee, state FROM calls WHERE state IN ('ringing','accepted')")).rows;
const doubled = (rows: { caller: string; callee: string }[]) => {
  const people = rows.flatMap((r) => [r.caller, r.callee]);
  return new Set(people).size !== people.length;
};
const endAll = () => suite.pool.query("UPDATE calls SET state = 'ended' WHERE state IN ('ringing','accepted')");

it("creates released together: every role mix, the circle and the mutual ring", async () => {
  const s = new PairLockScenario(suite, {}, media);
  const out: Record<string, string> = {};
  try {
    const [a, b, c] = await s.users(3) as [User, User, User];
    const [ab, bc, ca] = [await s.callEnabled(a, b), await s.callEnabled(b, c), await s.callEnabled(c, a)];
    const plans: Record<string, [User, string][]> = {
      "A>B, C>B": [[a, ab], [c, bc]],
      "A>B, B>C": [[a, ab], [b, bc]],
      "A>B, A>C": [[a, ab], [a, ca]],
      "B>A, C>A, B>C": [[b, ab], [c, ca], [b, bc]],
      "A>B, B>C, C>A": [[a, ab], [b, bc], [c, ca]],
      "A>B, B>A": [[a, ab], [b, ab]],
    };
    for (const [name, plan] of Object.entries(plans)) {
      for (let round = 0; round < 3; round += 1) {
        const gate = await s.hold(s.role("gate"), [tableLock("calls")]);
        const parked = await Promise.all(plan.map(([user, friendshipId], i) => {
          const role = s.role(`r${i}`);
          return s.park(role, () => s.send(role, "POST", "/v1/calls", user, { friendshipId })); // behind the gate, or (mutual ring) behind the first ring's call key
        }));
        await gate.release();
        const replies = await Promise.all(parked.map((p) => p.promise));
        const key = `${name} #${round}`;
        out[key] = `${replies.map((r) => `${r.statusCode}${r.statusCode >= 400 ? `:${(r.json() as { error: string }).error}` : ""}`).sort().join(" ")}${doubled(await live()) ? " TWO LIVE CALLS" : ""}`;
        await endAll();
      }
    }
  } finally { await s.finish(); }
  process.stdout.write(`RACES ${JSON.stringify(out, null, 1)}\n`);
  for (const value of Object.values(out)) {
    expect(value).not.toContain("TWO LIVE CALLS");
    expect(value.split(" ").filter((r) => r === "201")).toHaveLength(1);
    expect(value).not.toContain("500");
  }
}, 60_000);

it("storm: ring, accept, decline, cancel, end, token, sweep, clean-up and block at random for 12 s", async () => {
  await endAll();
  const s = new PairLockScenario(suite, {}, media);
  const errors:Record<string, number> = {};
  const replies: Record<string, number> = {};
  const bump = (into: Record<string, number>, key: string) => { into[key] = (into[key] ?? 0) + 1; };
  const users = await s.users(5);
  const by = new Map(users.map((u) => [u.accountId as string, u]));
  const pairs: { id: string; a: User; b: User; gone: boolean }[] = [];
  for (let i = 0; i < 5; i += 1) for (let j = i + 1; j < 5; j += 1) {
    pairs.push({ id: await s.callEnabled(users[i]!, users[j]!), a: users[i]!, b: users[j]!, gone: false });
  }
  const roles = Array.from({ length: 8 }, (_, i) => s.role(`w${i}`));
  for (const role of roles) role.pool.on("connect", (client) => {
    const c = client as unknown as { query: (...args: unknown[]) => unknown };
    const original = c.query.bind(c);
    c.query = (...args: unknown[]) => {
      const result = original(...args);
      if (result instanceof Promise) result.catch((e: { code?: string; constraint?: string; message: string }) => bump(errors, `${e.code ?? e.message}:${e.constraint ?? ""}`));
      return result;
    };
  });
  const svc = { pool: roles[0]!.pool, config: suite.config, media, warnRoomCleanup: () => undefined,
    delivery: { event: async () => undefined, standard: () => undefined, voip: () => undefined } } as never;
  const until = Date.now() + 12_000;
  let twice = 0;
  let samples = 0;
  await Promise.all(roles.map(async (role, n) => {
    while (Date.now() < until) {
      if (n === 0) { await expireRingingCalls(svc); await reconcileAcceptedCalls(svc); await retryRoomCleanup(svc); await nap(20); continue; }
      if (n === 1) { samples += 1; if (doubled(await live())) twice += 1; await nap(2); continue; }
      const p = pick(pairs);
      const dice = Math.random();
      if (dice < 0.5) {
        const r = await s.send(role, "POST", "/v1/calls", pick([p.a, p.b]), { friendshipId: p.id });
        bump(replies, `ring:${r.statusCode}:${r.statusCode >= 400 ? r.body : ""}`);
      } else if (dice < 0.97) {
        const rows = await live();
        if (!rows.length) continue;
        const row = pick(rows);
        const action = pick(row.state === "ringing" ? ["accept", "accept", "decline", "cancel"] : ["end", "token"]);
        const me = by.get(action === "cancel" ? row.caller : action === "end" || action === "token" ? pick([row.caller, row.callee]) : row.callee)!;
        const r = action === "token" ? await s.send(role, "POST", `/v1/calls/${row.id}/token`, me)
          : await s.send(role, "POST", `/v1/calls/${row.id}/actions`, me, { callId: row.id, action });
        bump(replies, `${action}:${r.statusCode}:${r.statusCode >= 400 ? r.body : ""}`);
      } else if (Date.now() > until - 5_000 && pairs.filter((x) => x.gone).length < 3) {
        p.gone = true;
        bump(replies, `block:${(await s.send(role, "POST", "/v1/blocks", p.a, { accountId: p.b.accountId })).statusCode}`);
      }
    }
  }));
  await s.finish();
  process.stdout.write(`STORM ${JSON.stringify({ errors, replies, twice, samples }, null, 1)}\n`);
  expect({ twice, errors }).toEqual({ twice: 0, errors: {} });
}, 60_000);
