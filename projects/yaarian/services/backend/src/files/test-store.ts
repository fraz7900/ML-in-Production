// T-056 A3: what the file store's test files share. Its kinds exist only in a test file's own schema.
import { newOpaqueId } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";
import { afterAll, afterEach, beforeAll } from "vitest";

import { one } from "../db.js";
import { checkedFriendship } from "../friends.js";
import type { HttpError } from "../http.js";
import { isolatedDatabase } from "../test-db.js";
import type { Kind } from "./kinds.js";
import { createFileStore } from "./store.js";

export const KEY = "SECRETKEY_SECRETKEY_01", CONTENT = Buffer.from("PRIVATE-BYTES of one person");
export const ONE = { files: 1, bytes: 1, days: 1, uses: 1 }, NOTHING = { files: 0, bytes: 0, days: 0, uses: 0 };
export const CLEAR = "DELETE FROM files; DELETE FROM file_days; DELETE FROM uses";
export const outcome = (act: () => unknown) => Promise.resolve().then(act)
  .catch((error: HttpError) => `${error.status} ${error.code}`);
export const trial: Kind = {
  name: "trial", maxBytes: 1_000, perDay: 10, lastTenth: false,
  async parties(db, owner, target) {
    const row = await one<{ account_a: string; account_b: string }>(db,
      "SELECT account_a, account_b FROM friendships WHERE id = $1 AND $2 IN (account_a, account_b)", [target, owner]);
    return row ? [row.account_a, row.account_b] : [];
  },
  async rule(db, owner, target) { await checkedFriendship(db, target, owner); },
  async use(db, _owner, _target, fileId) { await db.query("INSERT INTO uses VALUES ($1)", [fileId]); },
};
// Takes any target and has no second party.
export const loose: Kind =
  { ...trial, name: "trial2", parties: async () => [], rule: async () => {}, use: async () => {} };

export function gate() {
  let open!: () => void;
  return { opened: new Promise<void>((resolve) => { open = resolve; }), open: () => open() };
}
// Waits for a pause, and fails at once when the save ends without reaching it.
export const until = (reached: Promise<void>, ended: Promise<unknown>) => Promise.race([reached,
  ended.then((answer) => { throw new Error(`ended before the pause: ${String(answer)}`); })]);

/** The test file's own database. Filled by `useStoreSuite`. */
export const suite = {} as Awaited<ReturnType<typeof isolatedDatabase>>;
export function useStoreSuite() {
  beforeAll(async () => {
    Object.assign(suite, await isolatedDatabase());
    await suite.pool.query(`CREATE TABLE uses (file_id text NOT NULL);
      ALTER TABLE files DROP CONSTRAINT files_kind, ADD CONSTRAINT files_kind CHECK (kind IN ('trial', 'trial2'));
      ALTER TABLE file_days DROP CONSTRAINT file_days_kind,
        ADD CONSTRAINT file_days_kind CHECK (kind IN ('trial', 'trial2'))`);
  }, 40_000);
  afterAll(async () => { await suite.close?.(); });
  afterEach(async () => { await suite.pool.query(CLEAR); });
}

export const storeOn = (pool: Pool = suite.pool, ...kinds: Kind[]) =>
  createFileStore({ pool, kinds: kinds.length ? kinds : [trial, loose], maxTotalMb: 100, warn: () => {} });
export const stored = async () => (await suite.pool.query(`SELECT (SELECT count(*) FROM files)::int AS files,
  (SELECT count(*) FROM file_bytes)::int AS bytes, (SELECT coalesce(sum(n), 0) FROM file_days)::int AS days,
  (SELECT count(*) FROM uses)::int AS uses`)).rows[0];

export async function people() {
  const [me, friend, other] = [newOpaqueId("acct"), newOpaqueId("acct"), newOpaqueId("acct")];
  await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
    SELECT id, id, '2026-12-16', true FROM unnest($1::text[]) AS id`, [[me, friend, other]]);
  await suite.pool.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [`token-${me}`, me]);
  const befriend = async (second: string) => (await suite.pool.query<{ id: string }>(`INSERT INTO friendships
    (id, account_a, account_b, since) VALUES ($1, $2, $3, now()) RETURNING id`,
  [newOpaqueId("fshp"), ...[me, second].sort()])).rows[0]!.id;
  return { me, friend, session: { accountId: me, tokenHash: `token-${me}` },
    friendship: await befriend(friend), second: await befriend(other) };
}
export type People = Awaited<ReturnType<typeof people>>;
export const save = (p: People, store = storeOn(),
  { bytes = CONTENT, target = p.friendship, kind = "trial", key = KEY } = {}) =>
  store.keep(store.take(kind, { target, key, bytes }), p.session);
export const signOut = (p: People) => suite.pool.query("DELETE FROM sessions WHERE account_id = $1", [p.me]);
export const block = (p: People) => suite.pool.query("INSERT INTO blocks VALUES ($1, $2)", [p.friend, p.me]);

// A pool that runs `action` in place of the first statement that matches, for each rule given.
export type Action = (run: () => Promise<unknown>, client: PoolClient) => Promise<unknown>;
export function at(...rules: [RegExp, Action][]): Pool {
  const left = new Set(rules);
  return { connect: async () => {
    const client = await suite.pool.connect();
    const real = client.query.bind(client) as (query: unknown, values?: unknown) => Promise<unknown>;
    const hooked = (query: string | { text: string }, values?: unknown) => {
      const run = () => real(query, values);
      const rule = [...left].find(([match]) => match.test(typeof query === "string" ? query : query.text));
      if (!rule) return run();
      left.delete(rule);
      return rule[1](run, client);
    };
    // Writable, because `transact` lays its own `query` over this one.
    return Object.create(client, { query: { value: hooked, writable: true } }) as PoolClient;
  } } as unknown as Pool;
}
export const after = (effect: () => Promise<unknown>): Action =>
  async (run) => { const result = await run(); await effect(); return result; };
// A save that stops at that statement, before or after it has run.
export function paused(match: RegExp, when: "before" | "after", end?: "ROLLBACK") {
  const reached = gate(), go = gate();
  let pid = 0;
  const store = storeOn(at([match, async (run, client) => {
    pid = (client as unknown as { processID: number }).processID;
    const result = when === "after" ? await run() : undefined;
    reached.open();
    await go.opened;
    if (end) await client.query(end).then(() => { throw new Error("ended by the test"); });
    return when === "after" ? result : run();
  }]));
  return { store, reached: reached.opened, go: go.open, pid: () => pid };
}
