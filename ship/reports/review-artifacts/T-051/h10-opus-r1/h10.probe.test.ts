// Fresh Opus, round 1 of T-051 H10 at 5e8378fe: orders, waits, crashes and limits that the slice's own tests do not try.
// Lines that begin with SEEN are observations; an expect() holds what the contract or the brief promises.
import { createHash, randomUUID } from "node:crypto";

import { EXISTING_ACCOUNT_HEADER, CLOSE_ACCOUNT_HEADER, INVITATION_HEADER } from "@yaarian/shared";
import { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";

import { buildApp } from "@src/app.js";
import { createInvitation } from "@src/auth/invitations.js";
import { s0Violations } from "@src/lock-sites.js";
import { PairLockScenario, type Role } from "@src/pair-lock-harness.js";
import { isolatedDatabase } from "@src/test-db.js";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const HOLD_CODE = "SELECT 1 FROM invitations WHERE code_hash = $1 FOR UPDATE";
let db: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let redis: Redis;
let handles = 0;
const letters = (n: number) => String.fromCharCode(...[...String(n)].map((digit) => 97 + Number(digit)));
const handle = () => `op_${letters(++handles)}`;
const body = (installId: string, name = handle()) =>
  ({ installId, handle: name, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
const code = (seconds = 3_600) => createInvitation(db.pool, seconds);
const forgetLimits = async () => {
  const keys = await redis.keys(`${db.redisPrefix}:limit:*`);
  if (keys.length) await redis.del(...keys);
};
const register = (installId: string, invitation?: string, name = handle(), more: Record<string, string> = {}) => app.inject({
  method: "POST", url: "/v1/accounts", payload: body(installId, name),
  headers: { ...(invitation === undefined ? {} : { [INVITATION_HEADER]: invitation }), ...more } });
const row = async (invitation: string) => (await db.pool.query<{ used_at: Date | null; expires_at: Date }>(
  "SELECT used_at, expires_at FROM invitations WHERE code_hash = $1", [sha256(invitation)])).rows[0]!;
const living = async (installId: string) => (await db.pool.query("SELECT id, status, profile_set FROM accounts WHERE install_hash = $1",
  [sha256(installId)])).rows;
const scenario = async (test: (s: PairLockScenario) => Promise<void>) => {
  const s = new PairLockScenario(db, { INVITATION_REQUIRED: true });
  try { await test(s); } finally { await s.finish(); }
};
const send = (s: PairLockScenario, role: Role, installId: string, invitation?: string, name = handle()) => () =>
  s.send(role, "POST", "/v1/accounts", undefined, body(installId, name), invitation ? { [INVITATION_HEADER]: invitation } : {});

beforeAll(async () => {
  db = await isolatedDatabase();
  app = buildApp({ ...db, config: { ...db.config, INVITATION_REQUIRED: true } });
  await app.ready();
  redis = new Redis(db.config.REDIS_URL);
});
beforeEach(forgetLimits);
afterAll(async () => { await app?.close(); await redis?.quit(); await db?.close(); });

it("A a code that runs out while its row is waited for is refused", () => scenario(async (s) => {
  const invitation = await code(1.5);
  const phone = randomUUID();
  const held = await s.hold(s.role("holder"), [[HOLD_CODE, [sha256(invitation)]]]);
  const waiting = await s.park(s.role("late"), send(s, s.role("late"), phone, invitation), s.role("holder"));
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  await held.release();
  const reply = await waiting.promise;
  const { used_at, expires_at } = await row(invitation);
  console.log(`SEEN A ${reply.statusCode}; used ${used_at ? used_at.getTime() - expires_at.getTime() : "never"} ms after its end`);
  expect(reply.statusCode).toBe(403);
}));

it("A2 the same with two registrations only: the first fails for its handle after the code's end", () => scenario(async (s) => {
  const [invitation, taken] = [await code(1.5), handle()];
  const holder = await db.pool.connect();
  await holder.query("BEGIN");
  await holder.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ('acct_a2', $1, '2026-12-16', true)", [taken]);
  const first = s.start(send(s, s.role("first"), randomUUID(), invitation, taken));
  await s.until("first waits for the handle", async () => (await s.blockedBackends(s.role("first"))).length > 0);
  const second = await s.park(s.role("second"), send(s, s.role("second"), randomUUID(), invitation), s.role("first"));
  await new Promise((resolve) => setTimeout(resolve, 2_000));
  await holder.query("COMMIT");
  holder.release();
  const [one, two] = [await first.promise, await second.promise];
  console.log(`SEEN A2 first ${one.statusCode}, second ${two.statusCode}, half a second or more after the end`);
  expect(two.statusCode).toBe(403);
}));

it("B a code withdrawn by a commit while its row is waited for is refused", () => scenario(async (s) => {
  const invitation = await code();
  const holder = await db.pool.connect();
  await holder.query("BEGIN");
  await holder.query("UPDATE invitations SET expires_at = now() WHERE code_hash = $1", [sha256(invitation)]);
  const waiting = s.start(send(s, s.role("late"), randomUUID(), invitation));
  await s.until("late waits", async () => (await s.blockedBackends(s.role("late"))).length > 0);
  await holder.query("COMMIT");
  holder.release();
  expect((await waiting.promise).statusCode).toBe(403);
  expect((await row(invitation)).used_at).toBeNull();
}));

it("C one phone, two codes at once: one code only is used up", () => scenario(async (s) => {
  const phone = randomUUID();
  const [one, two] = [await code(), await code()];
  const holder = s.role("holder");
  const held = await s.hold(holder, [["SELECT 1 FROM invitations WHERE code_hash = ANY($1) FOR UPDATE", [[sha256(one), sha256(two)]]]]);
  const first = await s.park(s.role("one"), send(s, s.role("one"), phone, one), holder);
  const second = await s.park(s.role("two"), send(s, s.role("two"), phone, two), holder);
  await held.release();
  const replies = [await first.promise, await second.promise].map((reply) => reply.statusCode);
  const used = [await row(one), await row(two)].filter((entry) => entry.used_at).length;
  console.log(`SEEN C ${replies.join(" ")}; codes used: ${used}; living accounts: ${(await living(phone)).length}`);
  expect([replies, used]).toEqual([[201, 201], 1]);
}));

it("D the server's connection dies between the claim and the end: the code is free", () => scenario(async (s) => {
  const [invitation, phone, name] = [await code(), randomUUID(), handle()];
  // Another registration holds the handle, so the insert waits after the claim.
  const holder = s.role("holder");
  const held = await s.hold(holder, [["INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ('acct_hold', $1, '2026-12-16', true)", [name]]]);
  const waiting = await s.park(s.role("dying"), send(s, s.role("dying"), phone, invitation, name), holder);
  const [pid] = await s.blockedBackends(s.role("dying"), holder);
  await db.pool.query("SELECT pg_terminate_backend($1)", [pid]);
  const died = await waiting.promise;
  await held.release();
  expect((await row(invitation)).used_at).toBeNull();
  const again = await register(phone, invitation, name);
  console.log(`SEEN D ${died.statusCode} ${died.body}; again ${again.statusCode}`);
  expect(again.statusCode).toBe(201);
}));

it("E the reply is lost after the commit: the same request again gets in, with one living account", async () => {
  const [invitation, phone, name] = [await code(), randomUUID(), handle()];
  expect((await register(phone, invitation, name)).statusCode).toBe(201);
  const again = await register(phone, invitation, name);
  expect([again.statusCode, (await living(phone)).length]).toEqual([201, 1]);
});

it("F many at once with one code: one phone gets in, and every connection comes back", async () => {
  const invitation = await code();
  const started = Date.now();
  const replies = await Promise.all(Array.from({ length: 24 }, () => register(randomUUID(), invitation)));
  const count = (status: number) => replies.filter((reply) => reply.statusCode === status).length;
  console.log(`SEEN F 201: ${count(201)}, 403: ${count(403)}, other: ${24 - count(201) - count(403)}, ${Date.now() - started} ms`);
  expect([count(201), count(403)]).toEqual([1, 23]);
});

it("G four phones, one code, one handle that is taken: nobody uses the code up", async () => {
  const [taken, invitation] = [handle(), await code()];
  expect((await register(randomUUID(), await code(), taken)).statusCode).toBe(201);
  const replies = await Promise.all(Array.from({ length: 8 }, () => register(randomUUID(), invitation, taken)));
  console.log(`SEEN G ${replies.map((reply) => reply.statusCode).join(" ")}`);
  expect((await row(invitation)).used_at).toBeNull();
  expect(replies.every((reply) => reply.statusCode === 409)).toBe(true);
});

it("H the question of T-048 with a code: asked, not used up, and answered", async () => {
  const [phone, spare] = [randomUUID(), await code()];
  expect((await register(phone, await code())).statusCode).toBe(201);
  await db.pool.query("UPDATE accounts SET profile_set = true WHERE install_hash = $1", [sha256(phone)]);
  const asked = await register(phone, spare);
  const value = asked.headers[EXISTING_ACCOUNT_HEADER.toLowerCase()] as string;
  const closed = await register(phone, spare, handle(), { [CLOSE_ACCOUNT_HEADER]: value });
  expect([asked.statusCode, closed.statusCode, (await row(spare)).used_at]).toEqual([409, 201, null]);
  // A phone that has no account and says it closes one: the header changes nothing.
  const stranger = await register(randomUUID(), undefined, handle(), { [CLOSE_ACCOUNT_HEADER]: value });
  expect([stranger.statusCode, stranger.body]).toEqual([403, '{"error":"invitation_required"}']);
});

it("I the answer is the same for a free and a taken handle, in every header but the date", async () => {
  const taken = handle();
  expect((await register(randomUUID(), await code(), taken)).statusCode).toBe(201);
  const seen = new Set<string>();
  for (const [invitation, name] of [[undefined, taken], [undefined, handle()], ["0123456789ABCDEF", taken], ["0123456789ABCDEF", handle()]] as const) { // pragma: allowlist secret
    const reply = await register(randomUUID(), invitation, name);
    seen.add(JSON.stringify([reply.statusCode, { ...reply.headers, date: "" }, reply.body]));
  }
  console.log(`SEEN I ${[...seen].join(" ")}`);
  expect(seen.size).toBe(1);
});

it("J strangers without a code spend the shared limit: a tester with a code waits", async () => {
  const strangers = [];
  for (let index = 0; index < 120; index++) strangers.push((await register(randomUUID())).statusCode);
  const tester = await register(randomUUID(), await code());
  console.log(`SEEN J strangers ${[...new Set(strangers)].join(" ")}; tester ${tester.statusCode}`);
  await forgetLimits();
  // The same without the gate, as before this slice.
  const open = buildApp({ ...db });
  await open.ready();
  for (let index = 0; index < 120; index++) {
    await open.inject({ method: "POST", url: "/v1/accounts", payload: body(randomUUID()) });
  }
  const before = await open.inject({ method: "POST", url: "/v1/accounts", payload: body(randomUUID()) });
  console.log(`SEEN J without the gate: tester ${before.statusCode}`);
  await open.close();
});

it("K whether the time of use leads from a code to its account", async () => {
  const [mine, other] = [await code(), await code()];
  const phone = randomUUID();
  await register(randomUUID(), other);
  await register(phone, mine);
  const { rows } = await db.pool.query<{ id: string; ms: number }>(`
    SELECT a.id, abs(extract(epoch FROM a.created_at - i.used_at) * 1000)::float AS ms
    FROM invitations i, accounts a WHERE i.code_hash = $1 ORDER BY 2 LIMIT 2`, [sha256(mine)]);
  console.log(`SEEN K nearest account is the right one: ${rows[0]!.id === (await living(phone))[0]!.id}; ${rows[0]!.ms.toFixed(1)} ms away, the next ${rows[1]!.ms.toFixed(1)} ms`);
});

it("M a suspended, a banned and a closed account, with no code, a bad one and a good one", async () => {
  for (const status of ["suspended", "banned", "closed"]) {
    const phone = randomUUID();
    const mine = await register(phone, await code());
    const { accountId, sessionToken } = mine.json();
    await db.pool.query(status === "closed" ? "UPDATE accounts SET status = 'closed', closed_at = now(), install_hash = NULL, line_id = gen_random_uuid() WHERE id = $1"
      : `UPDATE accounts SET status = '${status}' WHERE id = $1`, [accountId]);
    await forgetLimits();
    const good = await code();
    const replies = [];
    for (const invitation of [undefined, "0123456789ABCDEF", good]) { // pragma: allowlist secret
      const reply = await register(phone, invitation);
      replies.push(`${reply.statusCode}${reply.statusCode === 201 ? "" : ` ${reply.json().error}`}`);
    }
    console.log(`SEEN M ${status}: none ${replies[0]}, bad ${replies[1]}, good ${replies[2]}; good one used: ${(await row(good)).used_at !== null}`);
    expect(sessionToken).toBeTruthy();
  }
  // A code far too long, and one with a comma as two headers give it.
  for (const odd of ["A".repeat(5_000), "0123456789ABCDEF, 0123456789ABCDEF", " ", "é"]) { // pragma: allowlist secret
    await forgetLimits();
    const reply = await register(randomUUID(), odd);
    console.log(`SEEN M odd (${odd.length} characters): ${reply.statusCode} ${reply.body}`);
  }
});

it("L the lock scan and other spellings of the table", () => {
  const rules = (files: Record<string, string>) => s0Violations(new Map(Object.entries(files)))
    .map((found) => found.rule).filter((rule) => rule.startsWith("T-051")).length;
  for (const sql of ["UPDATE invitations SET used_at = now()", 'UPDATE "invitations" SET used_at = now()', "UPDATE public.invitations SET used_at = now()",
    "SELECT 1 FROM accounts, invitations FOR UPDATE", "LOCK invitations", "TRUNCATE invitations", "SELECT 1 FROM\n invitations FOR UPDATE"]) {
    console.log(`SEEN L ${rules({ "auth/other.ts": `export function f(db) { db.query(\`${sql}\`); }` })} for ${JSON.stringify(sql)}`);
  }
  console.log(`SEEN L renamed import: ${rules({ "auth/other.ts": 'import { claimInvitation as take } from "./invitations.js"; export function f(db) { take(db, 1); }' })}`);
  console.log(`SEEN L namespace import: ${rules({ "auth/other.ts": 'import * as codes from "./invitations.js"; export function f(db) { codes["claim" + "Invitation"](db, 1); }' })}`);
  console.log(`SEEN L createInvitation elsewhere: ${rules({ "auth/other.ts": "export function f(db) { createInvitation(db, 1); }" })}`);
});
