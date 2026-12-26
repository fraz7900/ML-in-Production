// Probes of the reviewer for T-051 A1. They print what happens; the expectations state what was seen at ea314bd8.
import { randomUUID } from "node:crypto";
import { createServer, type Socket } from "node:net";
import type { AddressInfo } from "node:net";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { closeAccount, endForBarred } from "../../projects/yaarian/services/backend/src/auth/close-account.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { keyHolds, lockAccountForStatus, transact, whileRunning } from "../../projects/yaarian/services/backend/src/db.js";
import { change } from "../../projects/yaarian/services/backend/src/delivery.js";
import { HttpError } from "../../projects/yaarian/services/backend/src/http.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

describe("A1 probes", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
    services = { pool: suite.pool, config: suite.config, delivery: { event: async () => undefined, standard: () => undefined,
      warnEventRefused: () => undefined } } as unknown as Services;
  });
  afterAll(async () => { await app?.close(); await suite?.close(); });

  const state = async (call: { id: string; caller: { accountId: string } }) => (await suite.pool.query(`SELECT
    (SELECT status FROM accounts WHERE id = $1) AS account, (SELECT count(*)::int FROM sessions WHERE account_id = $1) AS sessions,
    (SELECT state FROM calls WHERE id = $2) AS call`, [call.caller.accountId, call.id])).rows[0];

  for (const how of ["async", "sync"] as const) for (const which of ["close", "barred"] as const) for (const budget of [undefined, 5_000]) {
    it(`211: ${how} throw marked commit, ${which}, budget ${budget}`, async () => {
      const call = await people.friendCall("ringing");
      const fail = () => { throw new HttpError(409, "conflict", true); };
      const between = how === "async" ? async () => fail() : (): Promise<void> => fail();
      const error = await change(suite.pool, async (db, deliver) => {
        const key = (await lockAccountForStatus(db, call.caller.accountId))!;
        const tx = { db, deliver, services };
        const heldCall = budget ? "within-budget" as const : "skip" as const;
        if (which === "barred") await endForBarred(tx, key, { between, heldCall });
        else await closeAccount(tx, key, { onlyIf: "not-closed", between, heldCall, mark: "none", erase: "nothing" });
      }, budget).catch((one: unknown) => one);
      console.log(`211 ${how} ${which} ${budget}: commit=${(error as HttpError).commit}`, JSON.stringify(await state(call)));
    });
  }

  it("226: nested and later marks", async () => {
    const { accountId } = await people.person();
    const seen: unknown[] = [];
    const kept = await transact(suite.pool, async (db) => {
      const key = (await lockAccountForStatus(db, accountId))!;
      seen.push(keyHolds(key, db));
      await whileRunning(db, async () => { seen.push(keyHolds(key, db)); });
      seen.push(keyHolds(key, db));
      return key;
    });
    await transact(suite.pool, async (db) => { seen.push(keyHolds(kept, db), keyHolds(kept, kept.db)); });
    console.log("226 in, nested, after nested, later tx, own client later:", JSON.stringify(seen));
  });

  it("227: a database that does not answer the connect, and what the log says", async () => {
    const sockets: Socket[] = [];
    const hole = createServer((socket) => { sockets.push(socket); });
    await new Promise<void>((resolve) => { hole.listen(0, "127.0.0.1", resolve); });
    const pool = new pg.Pool({ host: "127.0.0.1", port: (hole.address() as AddressInfo).port, max: 1, connectionTimeoutMillis: 200 });
    pool.on("error", () => undefined);
    const shut = new pg.Pool({ host: "127.0.0.1", port: 1, max: 1, connectionTimeoutMillis: 200 });
    const lines: unknown[] = [];
    for (const [name, one] of [["hole", pool], ["refused", shut]] as const) {
      const other = buildApp({ config: suite.config, pool: one, redisPrefix: suite.redisPrefix, log: (line: unknown) => { lines.push(line); } });
      const reply = await other.inject({ method: "GET", url: "/v1/me/profile", headers: { authorization: `Bearer yr1_${"a".repeat(43)}` } });
      console.log(`227 ${name}:`, reply.statusCode, reply.body);
      if (name === "hole") expect(reply.statusCode).toBe(503);
      await other.close().catch(() => undefined);
    }
    console.log("227 log:", JSON.stringify(lines));
    for (const socket of sockets) socket.destroy();
    hole.close();
  });

  it("237: headers", async () => {
    const show = async (method: "GET" | "HEAD" | "POST" | "OPTIONS", url: string, headers = {}) => {
      const { headers: got, statusCode } = await app.inject({ method, url, headers });
      console.log(`237 ${method} ${url}:`, statusCode, got["cache-control"], got.vary, got["content-length"]);
    };
    const who = await people.person();
    const signed = { authorization: `Bearer ${who.sessionToken}` };
    await show("GET", "/v1/catalog"); await show("HEAD", "/v1/catalog"); await show("POST", "/v1/calls", signed);
    await show("GET", "/v1/me/profile", signed); await show("HEAD", "/v1/me/profile", signed); await show("GET", "/v1/discovery", signed);
    await show("POST", "/v1/accounts"); await show("GET", "/v1/nothing"); await show("GET", "/healthz"); await show("GET", "/v1/events");
    await show("GET", "/v1/talk-requests", signed); await show("OPTIONS", "/v1/catalog");
    expect(randomUUID()).toBeTruthy();
  });
});
