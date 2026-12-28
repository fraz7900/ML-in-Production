import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";
import { createServer, type AddressInfo, type Socket } from "node:net";
import { fileURLToPath } from "node:url";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, INVITATION_HEADER, InvitationCode } from "@yaarian/shared";
import { Redis } from "ioredis";
import pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.js";
import { readConfig } from "../config.js";
import { Delivery } from "../delivery.js";
import { s0Violations } from "../lock-sites.js";
import { PairLockScenario, type Role } from "../pair-lock-harness.js";
import type { Services } from "../services.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { claimInvitation, createInvitation } from "./invitations.js";
import { registrar } from "./replace.js";

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");
const HOUR = 3_600;
const HOLD_CODE = "SELECT 1 FROM invitations WHERE code_hash = $1 FOR UPDATE";
const body = (installId: string, handle: string) =>
  ({ installId, handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
// Invented and never stored: a code of the right form that no server made.
const UNKNOWN = "0123456789ABCDEF"; // pragma: allowlist secret
const deployed = (DEPLOY_ENV: string) => ({
  DEPLOY_ENV, DATABASE_URL: "postgresql://127.0.0.1:1/example", REDIS_URL: "redis://127.0.0.1:1", CONSENT_ERA: "1",
  LIVEKIT_API_KEY: "example", LIVEKIT_API_SECRET: "x".repeat(32), DISCOVERY_CURSOR_SECRET: "x".repeat(32), // pragma: allowlist secret
  LIVEKIT_URL: "wss://voice.example.com", LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive",
  FRIEND_CALLS_ENABLED: "false",
});

describe("T-051 H10: the invitation setting", () => {
  it.each(["development", "test"])("is off when unsaid in %s", (DEPLOY_ENV) => {
    expect(readConfig({ DEPLOY_ENV })).toMatchObject({ INVITATION_REQUIRED: false, invitationSettingMissing: false });
    expect(readConfig({ DEPLOY_ENV, INVITATION_REQUIRED: "true" }).INVITATION_REQUIRED).toBe(true);
    expect(() => readConfig({ DEPLOY_ENV, INVITATION_REQUIRED: "yes" })).toThrow();
  });

  it.each(["staging", "production"])("is shut and marked missing when unsaid in %s", (DEPLOY_ENV) => {
    expect(readConfig(deployed(DEPLOY_ENV))).toMatchObject({ INVITATION_REQUIRED: true, invitationSettingMissing: true });
    for (const said of ["true", "false"]) {
      expect(readConfig({ ...deployed(DEPLOY_ENV), INVITATION_REQUIRED: said }))
        .toMatchObject({ INVITATION_REQUIRED: said === "true", invitationSettingMissing: false });
    }
  });

  it.each(["staging", "production"])("stops the start of %s with a fixed code when unsaid", (DEPLOY_ENV) => {
    const start = (extra: Record<string, string>) => spawnSync(process.execPath, ["--import", "tsx", "src/index.ts"], {
      cwd: fileURLToPath(new URL("../..", import.meta.url)), encoding: "utf8", timeout: 20_000,
      env: { PATH: process.env.PATH, ...deployed(DEPLOY_ENV), ERASING: "off", PORT: "0", ...extra } });
    expect(start({})).toMatchObject({ status: 1, stdout: "", stderr: "invitation_setting_required\n" });
    // Said, it gets past this rule and fails at the database, which is not there.
    expect(start({ INVITATION_REQUIRED: "false" }).stderr).toBe("startup_failed\n");
  }, 45_000);

  it("keeps the table to its own file and takes a code before the account's insert", () => {
    const rules = (files: Record<string, string>) => s0Violations(new Map(Object.entries(files)))
      .map((found) => found.rule).filter((rule) => rule.startsWith("T-051"));
    expect(rules({ "auth/other.ts": 'export function f(db) { db.query("UPDATE invitations SET used_at = now()"); }' }))
      .toHaveLength(1);
    expect(rules({ "auth/routes.ts": "export function f(db) { claimInvitation(db, 1); }" })).toHaveLength(1);
    expect(rules({ "auth/replace.ts": "async function attempt(db) { await insertAccount(db); await claimInvitation(db); }" }))
      .toHaveLength(1);
    // F-T-051-83: however the statement names the table. An import of the file is no statement.
    for (const sql of ["UPDATE public.invitations SET expires_at = now()", "SELECT 1 FROM accounts, invitations FOR UPDATE",
      "LOCK invitations", "TRUNCATE invitations", "SELECT 1 FROM ONLY /* a */ Invitations",
      // F-T-051-227: a line break or a tab written as an escape, right before the name.
      "DELETE FROM\\ninvitations", "DELETE FROM\\tinvitations"]) {
      expect(rules({ "auth/other.ts": `export function f(db) { db.query("${sql}"); }` }), sql).toHaveLength(1);
    }
    expect(rules({ "auth/other.ts": 'import { createInvitation } from "./invitations.js";' })).toEqual([]);
  });
});

describe.skipIf(skipDbTests)("T-051 H10: a new phone registers only with a code", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let open: ReturnType<typeof buildApp>;
  let redis: Redis;
  let origin: string;
  let handles = 0;
  const lines: string[] = [];

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db, config: { ...db.config, INVITATION_REQUIRED: true }, log: (line) => lines.push(line) });
    open = buildApp({ ...db });
    origin = await app.listen({ host: "127.0.0.1", port: 0 });
    await open.ready();
    redis = new Redis(db.config.REDIS_URL);
  });
  const forgetLimits = async () => {
    const keys = await redis.keys(`${db.redisPrefix}:limit:*`);
    if (keys.length > 0) await redis.del(...keys);
  };
  beforeEach(forgetLimits);
  afterAll(async () => {
    await app?.close();
    await open?.close();
    await redis?.quit();
    await db?.close();
  });

  const handle = () => `iv_${String.fromCharCode(...[...String(++handles)].map((digit) => 97 + Number(digit)))}`;
  const code = () => createInvitation(db.pool, HOUR);
  const headers = (invitation?: string): Record<string, string> =>
    invitation === undefined ? {} : { [INVITATION_HEADER]: invitation };
  const register = (installId: string, invitation?: string, name = handle(), target = app) => target.inject({
    method: "POST", url: "/v1/accounts", headers: headers(invitation), payload: body(installId, name) });
  // A used code is gone (F-T-051-82): nothing of it is left that could lead to an account.
  const used = async (invitation: string) =>
    (await db.pool.query("SELECT 1 FROM invitations WHERE code_hash = $1", [sha256(invitation)])).rowCount === 0;
  const statuses = async (installId: string) => (await db.pool.query<{ status: string }>(`SELECT status FROM accounts
    WHERE line_id = (SELECT line_id FROM accounts WHERE install_hash = $1) OR install_hash = $1 ORDER BY status`,
  [sha256(installId)])).rows.map((row) => row.status);
  const count = async () => (await db.pool.query("SELECT id FROM accounts")).rowCount;
  const refusal = [403, JSON.stringify({ error: "invitation_required" })];
  const reply = (response: { statusCode: number; body: string }) => [response.statusCode, response.body];
  const scenario = async (test: (s: PairLockScenario) => Promise<void>) => {
    const s = new PairLockScenario(db, { INVITATION_REQUIRED: true });
    try { await test(s); } finally { await s.finish(); }
  };
  const send = (s: PairLockScenario, role: Role, installId: string, invitation: string) => () =>
    s.send(role, "POST", "/v1/accounts", undefined, body(installId, handle()), headers(invitation));

  it("makes a code of the contract's form and keeps only its hash, good for the time it was given", async () => {
    const made = await Promise.all(Array.from({ length: 100 }, code));
    expect(made.every((one) => InvitationCode.safeParse(one).success)).toBe(true);
    expect(new Set(made).size).toBe(100);
    expect(new Set(made.join("")).size).toBe(32);
    const { rows } = await db.pool.query(`SELECT *, extract(epoch FROM expires_at - created_at)::int AS seconds
      FROM invitations WHERE code_hash = $1`, [sha256(made[0]!)]);
    expect(rows).toMatchObject([{ seconds: HOUR }]);
    expect(Object.keys(rows[0]).sort()).toEqual(["after_account_id", "code_hash", "created_at", "expires_at", "seconds"]);
    expect(JSON.stringify(rows)).not.toContain(made[0]);
    for (const time of [0, -1, Number.NaN, Infinity]) await expect(createInvitation(db.pool, time)).rejects.toThrow();
    await expect(db.pool.query("INSERT INTO invitations (code_hash, expires_at) VALUES ($1, now())", [UNKNOWN]))
      .rejects.toMatchObject({ code: "23514" });
  });

  it("lets one phone in with a code, and no second one with the same code", async () => {
    const invitation = await code();
    expect((await register(randomUUID(), invitation)).statusCode).toBe(201);
    expect(await used(invitation)).toBe(true);
    const before = await count();
    expect(reply(await register(randomUUID(), invitation))).toEqual(refusal);
    expect(await count()).toBe(before);
  });

  it("gives every bad code the same reply, before anything about the handle", async () => {
    const taken = handle();
    expect((await register(randomUUID(), await code(), taken)).statusCode).toBe(201);
    const [spent, expired, withdrawn, good] = [await code(), await code(), await code(), await code()];
    expect((await register(randomUUID(), spent)).statusCode).toBe(201);
    await db.pool.query("UPDATE invitations SET expires_at = clock_timestamp() - interval '1 second' WHERE code_hash = $1",
      [sha256(expired)]);
    await db.pool.query("UPDATE invitations SET expires_at = now() WHERE code_hash = $1", [sha256(withdrawn)]);
    const bad = [undefined, "", "x", good.slice(1), `${good}0`, good.match(/.{4}/g)!.join("-"), `${good}, ${good}`,
      UNKNOWN, spent, expired, withdrawn, "A".repeat(41), "A".repeat(15_000)]; // F-T-051-84: any length
    for (const invitation of bad) {
      await forgetLimits();
      const response = await register(randomUUID(), invitation, taken);
      expect(reply(response), invitation).toEqual(refusal);
    }
    // Two header lines, as a client may send them.
    const twice = await new Promise<unknown[]>((resolve, reject) => {
      const sent = httpRequest(`${origin}/v1/accounts`, { method: "POST",
        headers: { "content-type": "application/json", [INVITATION_HEADER]: [good, good] } }, (response) => {
        let text = "";
        response.on("data", (chunk) => (text += chunk)).on("end", () => resolve([response.statusCode, text]));
      });
      sent.on("error", reject).end(JSON.stringify(body(randomUUID(), taken)));
    });
    expect(twice).toEqual(refusal);
    expect(await used(good)).toBe(false);
  });

  it("does not use up a code when the handle is taken", async () => {
    const taken = handle();
    expect((await register(randomUUID(), await code(), taken)).statusCode).toBe(201);
    const invitation = await code();
    expect((await register(randomUUID(), invitation, taken)).statusCode).toBe(409);
    expect(await used(invitation)).toBe(false);
    expect((await register(randomUUID(), invitation)).statusCode).toBe(201);
  });

  it("asks no code of a phone with a living account, and leaves a code it sends unused", async () => {
    const phone = randomUUID();
    expect((await register(phone, await code())).statusCode).toBe(201);
    const invitation = await code();
    for (const sent of [undefined, "junk", invitation]) expect((await register(phone, sent)).statusCode).toBe(201);
    expect(await used(invitation)).toBe(false);
    // A used account is asked about as before, without a code.
    await forgetLimits();
    await db.pool.query("UPDATE accounts SET profile_set = true WHERE install_hash = $1", [sha256(phone)]);
    const asked = await register(phone);
    expect([asked.statusCode, asked.headers[EXISTING_ACCOUNT_HEADER.toLowerCase()]]).toEqual([409, expect.any(String)]);
    const closing = await app.inject({ method: "POST", url: "/v1/accounts", payload: body(phone, handle()),
      headers: { [CLOSE_ACCOUNT_HEADER]: asked.headers[EXISTING_ACCOUNT_HEADER.toLowerCase()] as string } });
    expect(closing.statusCode).toBe(201);
    for (const status of ["suspended", "banned"]) {
      await db.pool.query("UPDATE accounts SET status = $2 WHERE install_hash = $1", [sha256(phone), status]);
      expect(reply(await register(phone))).toEqual([403, JSON.stringify({ error: "suspended" })]);
    }
  });

  // F-T-051-84: not looked at either, so a good code's row held by another does not make the answer wait.
  it.each(["suspended", "banned"])("answers a %s phone without looking at its good code", (status) => scenario(async (s) => {
    const phone = randomUUID();
    expect((await register(phone, await code())).statusCode).toBe(201);
    await db.pool.query("UPDATE accounts SET status = $2 WHERE install_hash = $1", [sha256(phone), status]);
    const invitation = await code();
    await s.hold(s.role("holder"), [[HOLD_CODE, [sha256(invitation)]]]);
    expect(reply(await register(phone, invitation))).toEqual([403, JSON.stringify({ error: "suspended" })]);
    expect(await used(invitation)).toBe(false);
  }));

  // F-T-051-81: the one ahead rolls back, so PostgreSQL does not judge the statement's WHERE again after the wait.
  it("refuses a code that runs out while its row is waited for", () => scenario(async (s) => {
    const invitation = await createInvitation(db.pool, 2);
    const [holder, waiting] = [s.role("holder"), s.role("waiting")];
    const held = await s.hold(holder, [[HOLD_CODE, [sha256(invitation)]]]);
    const request = await s.park(waiting, send(s, waiting, randomUUID(), invitation), holder);
    await s.until("the code's end", async () => (await db.pool.query(
      "SELECT 1 FROM invitations WHERE code_hash = $1 AND expires_at < clock_timestamp()", [sha256(invitation)])).rowCount === 1);
    await held.release();
    expect(reply(await request.promise)).toEqual(refusal);
    expect(await used(invitation)).toBe(false);
  }));

  it("judges a code's time at the claim, not at the start of the transaction (F-T-051-84)", async () => {
    const invitation = await createInvitation(db.pool, 0.3);
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_sleep(0.5)");
      expect(await claimInvitation(client, invitation)).toEqual({ ok: false });
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  it("asks a code of a phone whose accounts are all closed", async () => {
    const phone = randomUUID();
    expect((await register(phone, await code())).statusCode).toBe(201);
    await db.pool.query(`UPDATE accounts SET status = 'closed', closed_at = now(), install_hash = NULL,
      line_id = gen_random_uuid() WHERE install_hash = $1`, [sha256(phone)]);
    expect(reply(await register(phone))).toEqual(refusal);
    expect((await register(phone, await code())).statusCode).toBe(201);
  });

  it("looks at no code where the server asks for none", async () => {
    const invitation = await code();
    expect((await register(randomUUID(), invitation, handle(), open)).statusCode).toBe(201);
    expect((await register(randomUUID(), "junk", handle(), open)).statusCode).toBe(201);
    expect(await used(invitation)).toBe(false);
  });

  it("checks form, name and rate limits before the code, as before", async () => {
    expect((await register(randomUUID(), undefined, "a")).statusCode).toBe(400);
    const phone = randomUUID();
    const answers: number[] = [];
    for (let tries = 0; tries < 6; tries++) answers.push((await register(phone)).statusCode);
    expect(answers).toEqual([403, 403, 403, 403, 403, 429]);
  });

  it("logs a fixed code only, and sends neither code nor anything but its hash to the database", async () => {
    const statements = vi.spyOn(pg.Client.prototype, "query");
    lines.length = 0;
    try {
      const invitation = await code();
      const replies = [await register(randomUUID(), invitation), await register(randomUUID(), invitation)];
      expect(replies.map((response) => response.statusCode)).toEqual([201, 403]);
      const sent = JSON.stringify(statements.mock.calls);
      expect(sent).toContain(sha256(invitation));
      expect(sent).not.toContain(invitation);
      expect(lines.join("")).toContain('"error":"invitation_required"');
      for (const secret of [invitation, sha256(invitation)]) {
        expect(lines.join("") + replies.map((response) => response.body).join("")).not.toContain(secret);
      }
    } finally {
      statements.mockRestore();
    }
  });

  // Both requests have read that the phone has no account, and both wait for the row of the code.
  const together = (phones: [string, string], invitation: string) => async (s: PairLockScenario) => {
    const [holder, one, two] = [s.role("holder"), s.role("one"), s.role("two")];
    const held = await s.hold(holder, [[HOLD_CODE, [sha256(invitation)]]]);
    const first = await s.park(one, send(s, one, phones[0], invitation), holder);
    const second = await s.park(two, send(s, two, phones[1], invitation));
    await held.release();
    return Promise.all([first.promise, second.promise]);
  };

  it("lets the same registration, sent twice at once, go the way of a phone with an account", () => scenario(async (s) => {
    const [phone, invitation] = [randomUUID(), await code()];
    const replies = await together([phone, phone], invitation)(s);
    expect(replies.map((response) => response.statusCode)).toEqual([201, 201]);
    expect(await statuses(phone)).toEqual(["active", "closed"]);
  }));

  it("lets exactly one of two phones in with one code", () => scenario(async (s) => {
    const before = await count();
    const replies = await together([randomUUID(), randomUUID()], await code())(s);
    expect(replies.map((response) => response.statusCode).sort()).toEqual([201, 403]);
    expect(await count()).toBe(before! + 1);
  }));

  // A registration that replaces begins again, finds its account closed meanwhile and claims its code; another
  // registration of the phone makes an account before its insert.
  it("does not use up its code when the phone gets an account meanwhile", () => scenario(async (s) => {
    const phone = randomUUID();
    expect((await register(phone, await code())).statusCode).toBe(201);
    const [mine, theirs] = [await code(), await code()];
    const [keys, row, late] = [s.role("keys"), s.role("row"), s.role("late")];
    const replacing = await s.hold(keys, ["SELECT pg_advisory_xact_lock(0, 0)"]);
    const request = await s.park(late, send(s, late, phone, mine), keys);
    await db.pool.query(`UPDATE accounts SET status = 'closed', closed_at = now(), install_hash = NULL,
      line_id = gen_random_uuid() WHERE install_hash = $1`, [sha256(phone)]);
    const held = await s.hold(row, [[HOLD_CODE, [sha256(mine)]]]);
    await replacing.release();
    await s.waitBlocked(late, row, request);
    expect((await register(phone, theirs)).statusCode).toBe(201);
    await held.release();
    expect((await request.promise).statusCode).toBe(201);
    expect([await used(mine), await used(theirs)]).toEqual([false, true]);
  }));

  // F-T-051-226: as above, but the code's time is over, so the claim is refused after its DELETE.
  it("never commits the removal of a code it refused, also when the phone has an account by then", () => scenario(async (s) => {
    const phone = randomUUID();
    expect((await register(phone, await code())).statusCode).toBe(201);
    const [mine, theirs] = [await code(), await code()];
    await db.pool.query("UPDATE invitations SET expires_at = now() - interval '1 second' WHERE code_hash = $1", [sha256(mine)]);
    const [keys, row, late] = [s.role("keys"), s.role("row"), s.role("late")];
    const replacing = await s.hold(keys, ["SELECT pg_advisory_xact_lock(0, 0)"]);
    const request = await s.park(late, send(s, late, phone, mine), keys);
    await db.pool.query(`UPDATE accounts SET status = 'closed', closed_at = now(), install_hash = NULL,
      line_id = gen_random_uuid() WHERE install_hash = $1`, [sha256(phone)]);
    const held = await s.hold(row, [[HOLD_CODE, [sha256(mine)]]]);
    await replacing.release();
    await s.waitBlocked(late, row, request);
    expect((await register(phone, theirs)).statusCode).toBe(201);
    await held.release();
    expect((await request.promise).statusCode).toBe(201);
    expect([await used(mine), await used(theirs)]).toEqual([false, true]);
  }));

  // F-T-051-228: one reading of the clock, when the code is made, not when its transaction began.
  it("counts a new code's time from the moment it is made, inside a long transaction too", async () => {
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_sleep(1.2)");
      const invitation = await createInvitation(client, 1);
      const { rows } = await client.query("SELECT extract(epoch FROM expires_at - created_at)::float8 AS secs FROM invitations WHERE code_hash = $1",
        [sha256(invitation)]);
      expect(rows).toEqual([{ secs: 1 }]);
      expect(await claimInvitation(client, invitation)).toEqual({ ok: true, afterAccountId: null });
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  // F-T-052-227: no free connection in time is "too busy", on every route, not a fault of the server.
  // F-T-051-348: the answer is the same, and the log tells the two apart.
  it.each(["database_pool_full", "database_no_answer"])("answers 503 when there is no connection, and logs %s", async (word) => {
    const signedIn = (await register(randomUUID(), await code())).json<{ sessionToken: string }>().sessionToken;
    // A database that takes the connection and then says nothing.
    const sockets: Socket[] = [];
    const silent = createServer((socket) => { sockets.push(socket); });
    await new Promise<void>((resolve) => { silent.listen(0, "127.0.0.1", resolve); });
    const url = new URL(db.config.DATABASE_URL);
    if (word === "database_no_answer") url.port = String((silent.address() as AddressInfo).port);
    const none = new pg.Pool({ connectionString: url.href, max: 1, connectionTimeoutMillis: 100 });
    const lines: string[] = [];
    const busy = buildApp({ config: db.config, pool: none, redisPrefix: db.redisPrefix, log: (line) => lines.push(line) });
    const held = word === "database_pool_full" ? await none.connect() : undefined;
    try {
      for (const reply of [await register(randomUUID(), undefined, handle(), busy),
        await busy.inject({ method: "GET", url: "/v1/me/profile", headers: { authorization: `Bearer ${signedIn}` } })]) {
        expect([reply.statusCode, reply.json()]).toEqual([503, { error: "internal" }]);
      }
      expect(lines.map((line) => JSON.parse(line) as { route?: string; error?: string }).filter((line) => line.route)
        .map((line) => [line.route, line.error])).toEqual([["/v1/accounts", word], ["/v1/me/profile", word]]);
    } finally {
      held?.release();
      await busy.close();
      await none.end();
      for (const socket of sockets) socket.destroy();
      silent.close();
    }
  });

  it("counts the wait for a code's row in the time of the registration",() => scenario(async (s) => {
    const invitation = await code();
    await s.hold(s.role("holder"), [[HOLD_CODE, [sha256(invitation)]]]);
    const services = { pool: s.role("waiting").pool, config: { ...db.config, INVITATION_REQUIRED: true },
      delivery: new Delivery(undefined, () => undefined) } as unknown as Services;
    const started = Date.now();
    await expect(registrar(services)({ installHash: sha256(randomUUID()), handle: handle(), clientVersion: "1.0.0",
      termsVersion: "2026-12-16", closeAccount: undefined, invitation }, new AbortController().signal, 300)).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(await used(invitation)).toBe(false);
  }));
});
