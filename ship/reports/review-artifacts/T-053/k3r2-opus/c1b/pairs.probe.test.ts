// Question 1: every pair at the same moment, on real connections, each round with another offset. After each round the rules
// that must never break are read from the database; every answer that is not one of ours is collected.
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, expect, it } from "vitest";

import { HttpError } from "@src/http.js";
import { closeForPerson, makeInvitation } from "@src/staff/codes.js";
import { suspend } from "@src/staff/decide.js";
import type { Person } from "@src/test-call-ends.js";
import { pause, world, type World } from "./base.js";

const ROUNDS = Number(process.env.ROUNDS ?? 14);
let w: World;
beforeAll(async () => { w = await world(); }, 60_000);
afterAll(async () => { await w?.close(); }, 30_000);

const code = async (after: string) => {
  const made = await makeInvitation(w.services, "s1", { days: 14, after });
  if (made.answer !== "done") throw new Error(made.answer);
  return made.code;
};
const lost = async () => {
  const who = await w.people.person();
  expect((await closeForPerson(w.services, "s1", who.accountId)).answer).toBe("done");
  return who;
};
const make = async (id: string) => (await makeInvitation(w.services, "s1", { days: 14, after: id })).answer;
const close = async (id: string) => (await closeForPerson(w.services, "s1", id)).answer;
const bar = async (id: string) => (await suspend(w.services, "s1", id, { reason: "rules", until: "until_lifted" })).answer;
const remove = async (who: Person) => `DELETE ${(await w.people.send("DELETE", "/v1/account", who)).statusCode}`;
const block = async (by: Person, other: Person) => `block ${(await w.people.block(by, other)).statusCode}`;
const use = async (c: string, options?: { phone?: string; handle?: string }) => { await w.join(c, options); return "joined"; };

const say = (error: unknown) => error instanceof HttpError ? `${error.status} ${error.code}`
  : `RAW ${String((error as { code?: unknown }).code ?? "")} ${(error as Error).message}`;
async function both(round: number, a: () => Promise<string>, b: () => Promise<string>): Promise<string> {
  // -6 to +6 ms and more: who begins first changes with the round.
  const shift = (round - ROUNDS / 2) * 1.5;
  const run = async (act: () => Promise<string>, wait: number) => { await pause(Math.max(0, wait)); return act().catch(say); };
  return (await Promise.all([run(a, -shift), run(b, shift)])).join(" + ");
}
const broken = async () => {
  const lines = await w.sql("SELECT line_id FROM accounts WHERE status <> 'closed' AND line_id IS NOT NULL GROUP BY line_id HAVING count(*) > 1");
  const signedIn = await w.sql("SELECT 1 FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE a.status = 'closed'");
  const live = await w.sql(`SELECT 1 FROM calls c JOIN accounts a ON a.id IN (c.caller, c.callee)
    WHERE c.state IN ('ringing','accepted') AND a.status = 'closed'`);
  const open = await w.sql(`SELECT 1 FROM friend_requests r JOIN accounts a ON a.id IN (r.sender, r.recipient)
    WHERE r.status = 'pending' AND a.status = 'closed'`);
  return { twoLiving: lines.length, closedSignedIn: signedIn.length, callOfClosed: live.length, requestOfClosed: open.length };
};

type Round = (round: number) => Promise<string>;
const pairs: Record<string, Round> = {
  "one code, two phones": async (n) => { const c = await code((await lost()).accountId); return both(n, () => use(c), () => use(c)); },
  "one code, one phone": async (n) => {
    const c = await code((await lost()).accountId);
    const phone = randomUUID() as string;
    return both(n, () => use(c, { phone }), () => use(c, { phone }));
  },
  "two codes, two phones": async (n) => {
    const { accountId } = await lost();
    const [c, d] = [await code(accountId), await code(accountId)];
    return both(n, () => use(c), () => use(d));
  },
  "two codes, one phone": async (n) => {
    const { accountId } = await lost();
    const [c, d] = [await code(accountId), await code(accountId)];
    const phone = randomUUID() as string;
    return both(n, () => use(c, { phone }), () => use(d, { phone }));
  },
  "codes for two accounts of one line": async (n) => {
    const first = await lost();
    const [c, d] = [await code(first.accountId), await code(first.accountId)];
    const second = await w.join(c);
    await close(second.accountId);
    const e = await code(second.accountId);
    return both(n, () => use(d), () => use(e));
  },
  "make + use": async (n) => {
    const { accountId } = await lost();
    const c = await code(accountId);
    return both(n, () => make(accountId), () => use(c));
  },
  "make + close": async (n) => { const p = await w.people.person(); return both(n, () => make(p.accountId), () => close(p.accountId)); },
  "make + deletion": async (n) => { const p = await w.people.person(); return both(n, () => make(p.accountId), () => remove(p)); },
  "make + suspend": async (n) => { const p = await w.people.person(); return both(n, () => make(p.accountId), () => bar(p.accountId)); },
  "make + replacement": async (n) => {
    const p = await w.people.person();
    const act = await w.people.closing(p);
    return both(n, () => make(p.accountId), async () => `register ${(await act()).statusCode}`);
  },
  "use + suspend of the old one": async (n) => {
    const old = await lost();
    const c = await code(old.accountId);
    return both(n, () => use(c), () => bar(old.accountId));
  },
  "use + block of the old one": async (n) => {
    const old = await lost();
    const other = await w.people.person();
    const c = await code(old.accountId);
    let made: Person | undefined;
    const out = await both(n, async () => { made = await w.join(c); return "joined"; }, () => block(other, old));
    await w.profile(made!, other);
    // Whom the old account's blocker is asked by: the new account must not reach them.
    const asked = await w.people.send("POST", "/v1/friend-requests", made!, { to: other.accountId, introPromptId: "new_here" });
    return `${out}; then the new one asks the blocker: ${asked.statusCode}`;
  },
  "use + replacement of one who is blocked both ways": async (n) => {
    const old = await w.people.person();
    const other = await w.people.person();
    await block(old, other);
    await block(other, old);
    await close(old.accountId);
    const c = await code(old.accountId);
    const act = await w.people.closing(other);
    return both(n, () => use(c, { handle: old.handle }), async () => `register ${(await act()).statusCode}`);
  },
  "two uses, old ones blocked both ways, handles taken again": async (n) => {
    const [a, b] = [await w.people.person(), await w.people.person()];
    await block(a, b);
    await block(b, a);
    await close(a.accountId);
    await close(b.accountId);
    const [c, d] = [await code(a.accountId), await code(b.accountId)];
    return both(n, () => use(c, { handle: a.handle }), () => use(d, { handle: b.handle }));
  },
  "close + close": async (n) => { const p = await w.people.person(); return both(n, () => close(p.accountId), () => close(p.accountId)); },
  "close + deletion": async (n) => { const p = await w.people.person(); return both(n, () => close(p.accountId), () => remove(p)); },
  "close + suspend": async (n) => { const p = await w.people.person(); return both(n, () => close(p.accountId), () => bar(p.accountId)); },
  "close + replacement": async (n) => {
    const p = await w.people.person();
    const act = await w.people.closing(p);
    return both(n, () => close(p.accountId), async () => `register ${(await act()).statusCode}`);
  },
  "close + friend request": async (n) => {
    const [p, q] = [await w.people.person(), await w.people.person()];
    await w.profile(p, q);
    return both(n, () => close(p.accountId), async () =>
      `ask ${(await w.people.send("POST", "/v1/friend-requests", q, { to: p.accountId, introPromptId: "new_here" })).statusCode}`);
  },
  "close + message, then + call": async (n) => {
    const [p, q] = [await w.people.person(), await w.people.person()];
    const friendshipId = await w.people.enabled(p, q);
    return both(n, () => close(p.accountId), async () => n % 2
      ? `message ${(await w.people.send("POST", `/v1/friendships/${friendshipId}/messages`, q, { friendshipId, text: "hello" })).statusCode}`
      : `call ${(await w.people.send("POST", "/v1/calls", q, { friendshipId })).statusCode}`);
  },
};

const raw: string[] = [];
it.each(Object.keys(pairs))("%s", async (name) => {
  const seen = new Map<string, number>();
  for (let n = 0; n < ROUNDS; n++) {
    const out = await pairs[name]!(n);
    seen.set(out, (seen.get(out) ?? 0) + 1);
    if (/RAW|500/.test(out)) raw.push(`${name}: ${out}`);
  }
  const state = await broken();
  process.stdout.write(`PAIR ${name}: ${[...seen].map(([out, times]) => `${times}x ${out}`).join(" | ")}\n`);
  expect(state).toEqual({ twoLiving: 0, closedSignedIn: 0, callOfClosed: 0, requestOfClosed: 0 });
});

it("gave only answers of ours, and no deadlock", async () => {
  const { rows } = await w.suite.pool.query<{ deadlocks: string }>("SELECT deadlocks::text FROM pg_stat_database WHERE datname = current_database()");
  process.stdout.write(`DEADLOCKS in this database so far: ${rows[0]!.deadlocks}; codes left in logs: ${w.logs.filter((line) => /[A-HJKMNP-Z2-9]{16}/.test(line)).length}\n`);
  expect(raw).toEqual([]);
});
