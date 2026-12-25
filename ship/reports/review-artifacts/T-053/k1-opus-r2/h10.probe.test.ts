// Fresh Opus, delta review of T-051 H10 at ee828a18: a used code is deleted. SEEN lines are observations, expect() holds a promise.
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
const HOLD_HANDLE = "INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $2, '2026-12-16', true)";
let db: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let redis: Redis;
let handles = 0;
const letters = (n: number) => String.fromCharCode(...[...String(n)].map((digit) => 97 + Number(digit)));
const handle = () => `oq_${letters(++handles)}`;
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
const left = async (invitation: string) => (await db.pool.query("SELECT 1 FROM invitations WHERE code_hash = $1", [sha256(invitation)])).rowCount === 1;
const living = async (installId: string) => (await db.pool.query<{ id: string }>("SELECT id FROM accounts WHERE install_hash = $1", [sha256(installId)])).rows;
const scenario = async (test: (s: PairLockScenario) => Promise<void>) => {
  const s = new PairLockScenario(db, { INVITATION_REQUIRED: true });
  try { await test(s); } finally { await s.finish(); }
};
const send = (s: PairLockScenario, role: Role, installId: string, invitation?: string, name = handle()) => () =>
  s.send(role, "POST", "/v1/accounts", undefined, body(installId, name), invitation ? { [INVITATION_HEADER]: invitation } : {});
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeAll(async () => {
  db = await isolatedDatabase();
  app = buildApp({ ...db, config: { ...db.config, INVITATION_REQUIRED: true } });
  await app.ready();
  redis = new Redis(db.config.REDIS_URL);
});
beforeEach(forgetLimits);
afterAll(async () => { await app?.close(); await redis?.quit(); await db?.close(); });

it("A2 two registrations, the first fails for its handle after the code's end: nobody gets in, the code stays", () => scenario(async (s) => {
  const [invitation, taken] = [await code(1.5), handle()];
  // The harness's holder rolls back; this one commits, so that the handle is really taken.
  const holder = await db.pool.connect();
  await holder.query("BEGIN");
  await holder.query(HOLD_HANDLE, ["acct_a2", taken]);
  const first = { promise: s.start(send(s, s.role("first"), randomUUID(), invitation, taken)).promise };
  await s.until("first waits for the handle", async () => (await s.blockedBackends(s.role("first"))).length > 0);
  const second = await s.park(s.role("second"), send(s, s.role("second"), randomUUID(), invitation), s.role("first"));
  await pause(1_800);
  await holder.query("COMMIT");
  holder.release();
  const replies = [(await first.promise).statusCode, (await second.promise).statusCode];
  console.log(`SEEN A2 ${replies.join(" ")}; code left: ${await left(invitation)}`);
  expect([replies[1], await left(invitation)]).toEqual([403, true]);
}));

it("B withdrawn, taken away or prolonged by a commit while its row is waited for", () => scenario(async (s) => {
  for (const [name, sql, status, stays] of [
    ["withdrawn", "UPDATE invitations SET expires_at = now() WHERE code_hash = $1", 403, true],
    ["taken away", "DELETE FROM invitations WHERE code_hash = $1", 403, false],
    ["prolonged", "UPDATE invitations SET expires_at = now() + interval '1 hour' WHERE code_hash = $1", 201, false]] as const) {
    const invitation = await code(name === "prolonged" ? 0.05 : 3_600);
    await pause(80);
    const holder = await db.pool.connect();
    await holder.query("BEGIN");
    await holder.query(sql, [sha256(invitation)]);
    const waiting = s.start(send(s, s.role(`late ${name}`), randomUUID(), invitation));
    await s.until("late waits", async () => (await s.blockedBackends(s.role(`late ${name}`))).length > 0);
    await holder.query("COMMIT");
    holder.release();
    expect([name, (await waiting.promise).statusCode, await left(invitation)]).toEqual([name, status, stays]);
  }
}));

it("C one phone, two codes at once; and the same phone and code twice", () => scenario(async (s) => {
  const [phone, one, two] = [randomUUID(), await code(), await code()];
  const held = await s.hold(s.role("holder"), [["SELECT 1 FROM invitations WHERE code_hash = ANY($1) FOR UPDATE", [[sha256(one), sha256(two)]]]]);
  const first = await s.park(s.role("one"), send(s, s.role("one"), phone, one), s.role("holder"));
  const second = await s.park(s.role("two"), send(s, s.role("two"), phone, two), s.role("holder"));
  await held.release();
  const replies = [await first.promise, await second.promise].map((reply) => reply.statusCode);
  expect([replies, [await left(one), await left(two)].filter(Boolean).length, (await living(phone)).length]).toEqual([[201, 201], 1, 1]);
  for (let round = 0; round < 6; round++) {
    await forgetLimits();
    const [same, only] = [randomUUID(), await code()];
    const both = await Promise.all(Array.from({ length: 4 }, () => register(same, only)));
    expect([both.map((r) => r.statusCode), await left(only), (await living(same)).length]).toEqual([[201, 201, 201, 201], false, 1]);
  }
}));

it("D the first dies while the second waits for its code: the second gets in, with one account", () => scenario(async (s) => {
  const [invitation, phone, other, name] = [await code(), randomUUID(), randomUUID(), handle()];
  const holder = s.role("holder");
  const held = await s.hold(holder, [[HOLD_HANDLE, ["acct_hold", name]]]);
  const dying = await s.park(s.role("dying"), send(s, s.role("dying"), phone, invitation, name), holder);
  const next = await s.park(s.role("next"), send(s, s.role("next"), other, invitation), s.role("dying"));
  const [pid] = await s.blockedBackends(s.role("dying"), holder);
  await db.pool.query("SELECT pg_terminate_backend($1)", [pid]);
  const replies = [(await dying.promise).statusCode, (await next.promise).statusCode];
  await held.release();
  console.log(`SEEN D ${replies.join(" ")}`);
  expect([replies[1], await left(invitation), (await living(phone)).length, (await living(other)).length]).toEqual([201, false, 0, 1]);
}));

it("O the first runs out of its 5 s while the second waits: the code goes to the second or stays", () => scenario(async (s) => {
  const [invitation, phone, other, name] = [await code(), randomUUID(), randomUUID(), handle()];
  const held = await s.hold(s.role("holder"), [[HOLD_HANDLE, ["acct_slow", name]]]);
  const started = Date.now();
  const slow = await s.park(s.role("slow"), send(s, s.role("slow"), phone, invitation, name), s.role("holder"));
  await pause(2_500);
  const next = await s.park(s.role("next"), send(s, s.role("next"), other, invitation), s.role("slow"));
  const first = await slow.promise;
  const after = Date.now() - started;
  const second = await next.promise;
  await held.release();
  console.log(`SEEN O first ${first.statusCode} ${first.body} after ${after} ms; second ${second.statusCode}; code left ${await left(invitation)}`);
  expect([second.statusCode, await left(invitation), (await living(phone)).length, (await living(other)).length]).toEqual([201, false, 0, 1]);
}));

it("E the reply is lost, F many at once, G a taken handle", async () => {
  const [invitation, phone, name] = [await code(), randomUUID(), handle()];
  const [before, again] = [await register(phone, invitation, name), await register(phone, invitation, name)];
  expect([before.statusCode, again.statusCode, (await living(phone)).length]).toEqual([201, 201, 1]);
  const single = await code();
  const replies = (await Promise.all(Array.from({ length: 24 }, () => register(randomUUID(), single)))).map((r) => r.statusCode);
  expect([replies.filter((x) => x === 201).length, replies.filter((x) => x === 403).length]).toEqual([1, 23]);
  await forgetLimits();
  const spare = await code();
  const taken = await Promise.all(Array.from({ length: 8 }, () => register(randomUUID(), spare, name)));
  expect([taken.every((r) => r.statusCode === 409), await left(spare)]).toEqual([true, true]);
});

it("H the question of T-048 leaves a good code alone; M suspended and banned", async () => {
  const [phone, spare] = [randomUUID(), await code()];
  expect((await register(phone, await code())).statusCode).toBe(201);
  await db.pool.query("UPDATE accounts SET profile_set = true WHERE install_hash = $1", [sha256(phone)]);
  const asked = await register(phone, spare);
  const closed = await register(phone, spare, handle(), { [CLOSE_ACCOUNT_HEADER]: asked.headers[EXISTING_ACCOUNT_HEADER.toLowerCase()] as string });
  expect([asked.statusCode, closed.statusCode, await left(spare)]).toEqual([409, 201, true]);
  for (const status of ["suspended", "banned"]) {
    await db.pool.query("UPDATE accounts SET status = $2 WHERE install_hash = $1", [sha256(phone), status]);
    const reply = await register(phone, spare);
    expect([reply.statusCode, reply.json().error, await left(spare)]).toEqual([403, "suspended", true]);
  }
});

it("Q the claim says no, but the phone has its account by now: what becomes of the code that ran out", () => scenario(async (s) => {
  const [phone, good, old] = [randomUUID(), await code(), await code(0.05)];
  await pause(80);
  // The second has read 'no account', and waits for the row of its old code, while the first registers the phone.
  const held = await s.hold(s.role("holder"), [[HOLD_CODE, [sha256(old)]]]);
  const late = await s.park(s.role("late"), send(s, s.role("late"), phone, old), s.role("holder"));
  expect((await register(phone, good)).statusCode).toBe(201);
  await held.release();
  const reply = await late.promise;
  console.log(`SEEN Q ${reply.statusCode}; living ${(await living(phone)).length}; the old code is left: ${await left(old)}`);
}));

it("R what the deleted row still says while it is not cleaned away", async () => {
  const [mine, phone] = [await code(), randomUUID()];
  const old = await db.pool.connect();
  await old.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await old.query("SELECT 1 FROM invitations LIMIT 1");
  for (let index = 0; index < 3; index++) await register(randomUUID(), await code());
  await register(phone, mine);
  for (let index = 0; index < 3; index++) await register(randomUUID(), await code());
  const [{ xmax }] = (await old.query("SELECT xmax::text AS xmax FROM invitations WHERE code_hash = $1", [sha256(mine)])).rows;
  await old.query("ROLLBACK");
  old.release();
  const found = (await db.pool.query("SELECT id FROM accounts WHERE xmin::text = $1", [xmax])).rows;
  const [{ dead }] = (await db.pool.query("SELECT n_dead_tup::int AS dead FROM pg_stat_user_tables WHERE relname = 'invitations' AND schemaname = current_schema()")).rows;
  console.log(`SEEN R the row's deleter is the account's maker: ${found.length === 1 && found[0].id === (await living(phone))[0]!.id}; dead rows counted ${dead}`);
  // Which ordinary column could lead there?
  const columns = (await db.pool.query(`SELECT table_name || '.' || column_name AS c FROM information_schema.columns
    WHERE table_schema = current_schema() AND (table_name = 'invitations' OR column_name LIKE '%invit%') ORDER BY 1`)).rows.map((r) => r.c);
  console.log(`SEEN R columns ${columns.join(" ")}`);
});

it("L the scan: spellings, and whether something ordinary is refused", () => {
  const rules = (text: string) => s0Violations(new Map([["auth/other.ts", text]])).filter(({ rule }) => rule.startsWith("T-051")).length;
  for (const sql of ["UPDATE invitations SET expires_at = now()", 'UPDATE "invitations" SET expires_at = now()', "UPDATE public.invitations SET expires_at = now()",
    "SELECT 1 FROM accounts, invitations FOR UPDATE", "LOCK invitations", "TRUNCATE invitations", "SELECT 1 FROM\n invitations FOR UPDATE"]) {
    expect([sql, rules(`export function f(db) { db.query(\`${sql}\`); }`)]).toEqual([sql, 1]);
  }
  for (const [name, text] of Object.entries({
    template: 'const t = "invitations"; export function f(db) { db.query(`LOCK ${t}`); }',
    dynamicImport: 'export const f = async () => import("./invitations.js");',
    aliasImport: 'import { createInvitation } from "@src/auth/invitations.js";',
    route: 'app.get("/v1/invitations", f);',
    words: 'throw new Error("no invitations left");',
    pathLike: 'export function f(db) { db.query("./invitations"); }',
    namespace: 'import * as codes from "./invitations.js"; export function f(db) { codes["claim" + "Invitation"](db, 1); }',
  })) console.log(`SEEN L ${name}: ${rules(text) ? "refused" : "passes"}`);
});
