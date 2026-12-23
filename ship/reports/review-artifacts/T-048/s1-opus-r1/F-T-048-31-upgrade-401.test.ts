// F-T-048-31. A server of 8b8ba26e serves while 029 is applied by the new loader. Paths: this file lies in
// <copy>/services/backend/src/auth/, and the source of 8b8ba26e in <copy>/services/base-backend/.
// Variant: R31_VARIANT=safe replaces the rewrite in 029 by UPDATE + ANALYZE (no table rewrite).
import { randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp as buildOldApp } from "../../../base-backend/src/app.js";
import { migrate as oldMigrate } from "../../../base-backend/src/db.js";
import { migrate } from "../db.js";
import { isolatedDatabase } from "../test-db.js";

const REWRITE = "ALTER TABLE accounts ALTER COLUMN install_id TYPE uuid USING NULL::uuid;";
const SAFE = "UPDATE accounts SET install_id = NULL WHERE install_id IS NOT NULL; ANALYZE accounts;";
const MIGRATIONS = new URL("../../migrations/", import.meta.url);

describe("F-T-048-31: an old server serves while 029 runs", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let owner: Pool;
  let base: string;
  let newMigrations: URL;
  const schemas: string[] = [];
  const closers: (() => Promise<unknown>)[] = [];

  beforeAll(async () => {
    db = await isolatedDatabase();
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.delete("options");
    base = url.href;
    owner = new Pool({ connectionString: base });
    newMigrations = MIGRATIONS;
    if (process.env.R31_VARIANT === "safe") {
      const directory = await mkdtemp(new URL("../../../variant-", import.meta.url).pathname);
      for (const file of await readdir(MIGRATIONS)) {
        const text = await readFile(new URL(file, MIGRATIONS), "utf8");
        if (file.startsWith("029")) expect(text).toContain(REWRITE);
        await writeFile(`${directory}/${file}`, text.replace(REWRITE, SAFE));
      }
      newMigrations = pathToFileURL(`${directory}/`);
    }
  }, 30_000);
  afterAll(async () => {
    for (const close of closers.reverse()) await close();
    for (const schema of schemas) await owner.query(`DROP SCHEMA ${schema} CASCADE`);
    await owner.end();
    await db.close();
  }, 30_000);

  async function oldServer(wrap: (pool: Pool) => void = () => undefined) {
    const schema = `r31_${randomUUID().replaceAll("-", "")}`;
    schemas.push(schema);
    await owner.query(`CREATE SCHEMA ${schema}`);
    const url = new URL(base);
    url.searchParams.set("options", `-c search_path=${schema}`);
    const pool = new Pool({ connectionString: url.href, max: 20, statement_timeout: 12_000 });
    const other = new Pool({ connectionString: url.href });
    await oldMigrate(pool); // 001 to 025: the base has no 029
    wrap(pool);
    const app = buildOldApp({ config: { ...db.config, DATABASE_URL: url.href }, pool, redisPrefix: `${db.redisPrefix}:${schema}`,
      log: () => undefined });
    await app.ready();
    closers.push(() => pool.end(), () => other.end(), () => app.close());
    const send = (method: "POST" | "GET", path: string, token?: string, payload?: object) => app.inject({ method, url: path,
      ...(payload && { payload }), ...(token && { headers: { authorization: `Bearer ${token}` } }) });
    const register = async (handle: string) => {
      const reply = await send("POST", "/v1/accounts", undefined, { installId: randomUUID(), handle, clientVersion: "1.0.0",
        acceptedTermsVersion: "2026-12-16", declaredAdult: true });
      expect(reply.statusCode).toBe(201);
      return reply.json() as { accountId: string; sessionToken: string };
    };
    return { pool, other, send, register };
  }

  it("never tells a person with a valid sign-in that it is over (one request held at its snapshot)", async () => {
    let arrived!: () => void;
    let go!: () => void;
    let armed = false;
    const atSnapshot = new Promise<void>((resolve) => { arrived = resolve; });
    const gate = new Promise<void>((resolve) => { go = resolve; });
    const server = await oldServer((pool) => {
      const connect = pool.connect.bind(pool);
      pool.connect = (async (callback?: Parameters<typeof connect>[0]) => {
        if (callback) return connect(callback); // pool.query uses the callback form
        const client = await connect() as PoolClient;
        const query = client.query.bind(client);
        client.query = (async (...args: Parameters<typeof query>) => {
          const text = typeof args[0] === "string" ? args[0] : "";
          const result = await (query as (...values: unknown[]) => Promise<unknown>)(...args);
          if (armed && text.startsWith("BEGIN ISOLATION LEVEL REPEATABLE READ")) { arrived(); await gate; }
          return result;
        }) as typeof client.query;
        return client;
      }) as typeof pool.connect;
    });
    const me = await server.register("still_owl");
    const you = await server.register("still_moth");
    armed = true;
    const reply = server.send("POST", "/v1/blocks", me.sessionToken, { accountId: you.accountId });
    await atSnapshot; // signed in already; its snapshot is not taken yet

    // Any uncommitted write to `sessions` (a renewal, say) keeps 029 waiting at its last statement, with accounts locked.
    const renewal = await server.other.connect();
    await renewal.query("BEGIN; UPDATE sessions SET expires_at = expires_at");
    const upgrade = migrate(server.other, newMigrations);
    const waiting = (relation: string) => vi.waitFor(async () => {
      expect((await owner.query(`SELECT 1 FROM pg_locks WHERE NOT granted AND relation = to_regclass($1)`,
        [`${schemas.at(-1)}.${relation}`])).rowCount).toBe(1);
    }, { timeout: 8_000, interval: 10 });
    await waiting("sessions");
    go();
    await waiting("accounts");
    await renewal.query("COMMIT");
    renewal.release();
    await upgrade;

    const status = (await reply).statusCode;
    const after = (await server.send("GET", "/v1/friendships", me.sessionToken)).statusCode;
    console.log(`R31 held request: ${status}; the same sign-in afterwards: ${after}`);
    expect(after).toBe(200);
    expect(status).not.toBe(401);
  }, 30_000);

  it("never does so under ordinary load either", async () => {
    const counts: Record<string, number> = {};
    for (let round = 0; round < 6; round++) {
      const server = await oldServer();
      const me = await server.register("busy_owl");
      const you = await server.register("busy_moth");
      await server.pool.query(`INSERT INTO accounts (id, install_id, handle, terms_version, declared_adult)
        SELECT 'acct_fill_' || n, gen_random_uuid(), 'fill_' || n, '2026-12-16', true FROM generate_series(1, 2000) n`);
      let running = true;
      const clients = Array.from({ length: 8 }, async () => {
        while (running) {
          const { statusCode } = await server.send("POST", "/v1/blocks", me.sessionToken, { accountId: you.accountId });
          counts[statusCode] = (counts[statusCode] ?? 0) + 1;
        }
      });
      await new Promise((resolve) => setTimeout(resolve, 150));
      await migrate(server.other, newMigrations);
      await new Promise((resolve) => setTimeout(resolve, 100));
      running = false;
      await Promise.all(clients);
    }
    console.log(`R31 load, 6 upgrades, replies by status: ${JSON.stringify(counts)}`);
    expect(counts[401] ?? 0).toBe(0);
  }, 60_000);
});
