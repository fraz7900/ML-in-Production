// T-055 b1, migration 040. At a head WITHOUT 040 (the version before it): that server beside the new columns. At a head with it: time and
// locks on a filled database, and what a running request and the migration do to each other.
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";

import { Pool } from "pg";
import { expect, it } from "vitest";

import { isolatedDatabase } from "@src/test-db.js";

import { delay, kit, RULES, say } from "./kit.js";
import { suspend } from "@src/staff/decide.js";

const DIRECTORY = new URL("../../../../projects/yaarian/services/backend/migrations/", import.meta.url);
const NAME = "040_bio_and_opener.sql";
const SQL = readFileSync(new URL("./040.sql", import.meta.url), "utf8");
const HAS = existsSync(new URL(NAME, DIRECTORY));

it.skipIf(HAS)("the version before, beside the new columns", async () => {
  const k = await kit();
  try {
    await k.sql(SQL);
    const [a, b, c] = [await k.people.person(), await k.people.person(), await k.people.person()];
    const card = { interests: ["music"], languages: ["en"] };
    for (const one of [a, b, c]) expect((await k.people.send("PUT", "/v1/me/profile", one, card)).statusCode).toBe(200);
    // Written by the newer server meanwhile.
    await k.sql("UPDATE accounts SET bio = 'Written by the newer one' WHERE id = $1", [b.accountId]);
    expect((await k.people.send("PUT", "/v1/me/profile", b, card)).statusCode).toBe(200);
    expect((await k.sql("SELECT bio FROM accounts WHERE id = $1", [b.accountId]))[0].bio).toBe("Written by the newer one");
    const friendshipId = await k.people.enabled(a, b);
    await k.sql("UPDATE friendships SET opener_asked_by = $1, opener_prompt_id = 'ask_song' WHERE id = $2", [a.accountId, friendshipId]);
    const replies: [string, number, boolean][] = [];
    const get = async (path: string) => { const reply = await k.people.send("GET", path, a); replies.push([path.replace(/_[A-Za-z0-9_-]{12,}/g, "_*"), reply.statusCode, /bio|opener|newer one|ask_song/.test(reply.body)]); };
    for (const path of ["/v1/me/profile", `/v1/profiles/${b.accountId}`, "/v1/discovery?languages=en&limit=50", "/v1/friendships", `/v1/friendships/${friendshipId}/messages`,
      `/v1/friendships/${friendshipId}/call-consent`]) await get(path);
    const call = await k.people.send("POST", "/v1/calls", a, { friendshipId });
    expect(call.statusCode).toBeLessThan(300);
    await get(`/v1/calls/${call.json().id}`);
    const id = await k.report(a, b);
    expect((await k.sql("SELECT bio FROM reports WHERE id = $1", [id]))[0].bio).toBeNull();
    expect((await suspend(k.services, "s1", b.accountId, RULES)).answer).toBe("done");
    await k.remove(c);
    await k.reinstall(a, `anew_${a.handle}`);
    say("THE VERSION BEFORE", replies);
    expect(replies.every(([, status, tells]) => status === 200 && !tells)).toBe(true);
  } finally {
    await k.close();
  }
});

it.skipIf(!HAS)("a filled database: time, locks, and requests that run meanwhile", async () => {
  const db = await isolatedDatabase();
  const url = new URL(db.config.DATABASE_URL);
  url.searchParams.delete("options");
  const owner = new Pool({ connectionString: url.href });
  const schema = `migration_${randomUUID().replaceAll("-", "")}`;
  const pool = new Pool({ connectionString: url.href, options: `-c search_path=${schema}`, max: 6 });
  const N = Number(process.env.FILL ?? 100_000);
  try {
    await owner.query(`CREATE SCHEMA ${schema}`);
    const files = (await readdir(DIRECTORY)).sort().filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name) && name < NAME);
    for (const file of files) await pool.query(await readFile(new URL(file, DIRECTORY), "utf8"));
    await pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, created_at)
      SELECT 'acct_' || lpad(i::text, 24, '0'), 'h' || i, '2026-12-16', true, now() FROM generate_series(1, $1::int) i`, [N]);
    await pool.query(`INSERT INTO friendships (id, account_a, account_b, since)
      SELECT 'fshp_' || lpad(i::text, 24, '0'), 'acct_' || lpad(i::text, 24, '0'), 'acct_' || lpad((i + 1)::text, 24, '0'), now()
      FROM generate_series(1, $1::int - 1) i`, [N]);
    await pool.query(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
      SELECT 'rpt_' || lpad(i::text, 24, '0'), 'acct_' || lpad(i::text, 24, '0'), 'acct_' || lpad((i + 1)::text, 24, '0'), 'profile', 'other', now(), now() + interval '30 days'
      FROM generate_series(1, $1::int - 1) i`, [N]);
    const nodes = async () => (await pool.query(`SELECT relname, relfilenode FROM pg_class WHERE relnamespace = $1::regnamespace AND relname IN ('accounts', 'friendships', 'reports') ORDER BY 1`, [schema])).rows;
    const before = await nodes();
    const client = await pool.connect();
    const started = performance.now();
    await client.query("BEGIN");
    await client.query(SQL);
    const locks = (await client.query(`SELECT relation::regclass::text AS table, mode FROM pg_locks WHERE pid = pg_backend_pid() AND relation::regclass::text ~ '(accounts|friendships|reports)$' ORDER BY 1, 2`)).rows;
    await client.query("ROLLBACK");
    const milliseconds = Math.round(performance.now() - started);
    expect(await nodes()).toEqual(before);

    // A request reads a friendship and then an account (as checkedFriendship's callers do) while the migration has the accounts.
    const other = await pool.connect();
    await other.query("BEGIN");
    await other.query("SELECT 1 FROM friendships LIMIT 1");
    await client.query("BEGIN");
    const running = client.query(SQL).then(() => "done", (error: { code: string }) => error.code);
    await delay(300);
    const waiting = (await owner.query("SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype = 'relation'")).rows[0].n;
    const asked = performance.now();
    const request = await other.query("SELECT 1 FROM accounts LIMIT 1").then(() => "done", (error: { code: string }) => error.code);
    const wait = Math.round(performance.now() - asked);
    await other.query("ROLLBACK");
    const migration = await running;
    await client.query("ROLLBACK");
    // Without a deadlock: a long read of a report holds the migration, which holds the accounts for everybody.
    await other.query("BEGIN");
    await other.query("SELECT 1 FROM reports LIMIT 1");
    await client.query("BEGIN");
    const second = client.query(SQL).then(() => "done", (error: { code: string }) => error.code);
    await delay(300);
    const blocked = await pool.query("SET statement_timeout = 1000; SELECT 1 FROM accounts LIMIT 1").then(() => "not held", () => "held for as long as the read runs");
    await other.query("COMMIT");
    const secondEnd = await second;
    await client.query("COMMIT");
    client.release();
    other.release();
    const insert = await pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ('acct_new', 'fresh', '2026-12-16', true) RETURNING bio");
    say("MIGRATION", { rows: N, milliseconds, locks, waiting, request, wait, migration, blocked, secondEnd, old: insert.rows });
    // The same file as in the repository.
    expect(await readFile(new URL(NAME, DIRECTORY), "utf8")).toBe(SQL);
  } finally {
    await pool.end();
    await owner.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await owner.end();
    await db.close();
  }
}, 300_000);
