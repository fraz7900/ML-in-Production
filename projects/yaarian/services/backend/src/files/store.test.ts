// T-056 A3: the store saves a file once and whole. Its kinds here exist only in this suite, in its own schema.
import { setTimeout as delay } from "node:timers/promises";
import { inspect } from "node:util";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool, PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { lockAccountForStatus, lockMembership, one, transact } from "../db.js";
import { checkedFriendship } from "../friends.js";
import { HttpError } from "../http.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import type { Kind } from "./kinds.js";
import { createFileStore, type Held } from "./store.js";

const KEY = "SECRETKEY_SECRETKEY_01", CONTENT = Buffer.from("PRIVATE-BYTES of one person");
const ONE = { files: 1, bytes: 1, days: 1, uses: 1 }, NOTHING = { files: 0, bytes: 0, days: 0, uses: 0 };
const CLEAR = "DELETE FROM files; DELETE FROM file_days; DELETE FROM uses";
const outcome = (act: () => unknown) => Promise.resolve().then(act)
  .catch((error: HttpError) => `${error.status} ${error.code}`);
const trial: Kind = {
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
const loose: Kind = { ...trial, name: "trial2", parties: async () => [], rule: async () => {}, use: async () => {} };

function gate() {
  let open!: () => void;
  return { opened: new Promise<void>((resolve) => { open = resolve; }), open: () => open() };
}
// Waits for a pause, and fails at once when the save ends without reaching it.
const until = (reached: Promise<void>, ended: Promise<unknown>) => Promise.race([reached,
  ended.then((answer) => { throw new Error(`ended before the pause: ${String(answer)}`); })]);

describe.skipIf(skipDbTests)("T-056 A3: the file store", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    await suite.pool.query(`CREATE TABLE uses (file_id text NOT NULL);
      ALTER TABLE files DROP CONSTRAINT files_kind, ADD CONSTRAINT files_kind CHECK (kind IN ('trial', 'trial2'));
      ALTER TABLE file_days DROP CONSTRAINT file_days_kind,
        ADD CONSTRAINT file_days_kind CHECK (kind IN ('trial', 'trial2'))`);
  }, 40_000);
  afterAll(async () => { await suite?.close(); });
  afterEach(async () => { await suite.pool.query(CLEAR); });

  const storeOn = (pool: Pool = suite.pool, ...kinds: Kind[]) =>
    createFileStore({ pool, kinds: kinds.length ? kinds : [trial, loose] });
  const stored = async () => (await suite.pool.query(`SELECT (SELECT count(*) FROM files)::int AS files,
    (SELECT count(*) FROM file_bytes)::int AS bytes, (SELECT coalesce(sum(n), 0) FROM file_days)::int AS days,
    (SELECT count(*) FROM uses)::int AS uses`)).rows[0];

  async function people() {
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
  type People = Awaited<ReturnType<typeof people>>;
  const save = (p: People, store = storeOn(), { bytes = CONTENT, target = p.friendship, kind = "trial" } = {}) =>
    store.keep(store.take(kind, { target, key: KEY, bytes }), p.session);
  const signOut = (p: People) => suite.pool.query("DELETE FROM sessions WHERE account_id = $1", [p.me]);
  const block = (p: People) => suite.pool.query("INSERT INTO blocks VALUES ($1, $2)", [p.friend, p.me]);

  // A pool that runs `action` in place of the first statement that matches, for each rule given.
  type Action = (run: () => Promise<unknown>, client: PoolClient) => Promise<unknown>;
  function at(...rules: [RegExp, Action][]): Pool {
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
  const after = (effect: () => Promise<unknown>): Action =>
    async (run) => { const result = await run(); await effect(); return result; };
  // A save that stops at that statement, before or after it has run.
  function paused(match: RegExp, when: "before" | "after", end?: "ROLLBACK") {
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

  it("makes one file, one use and one count of one key sent eight times at once", async () => {
    const p = await people();
    const ids = await Promise.all(Array.from({ length: 8 }, () => save(p)));
    expect(new Set(ids).size).toBe(1);
    expect(await stored()).toEqual(ONE);
    const { rows } = await suite.pool.query(
      "SELECT id, owner_id, kind, size, b.bytes FROM files JOIN file_bytes b ON b.file_id = id");
    expect(rows).toEqual([{ id: ids[0], owner_id: p.me, kind: "trial", size: CONTENT.length, bytes: CONTENT }]);
  });

  it("answers a repeat and other content only after the sign-in and the rule", async () => {
    const p = await people();
    const id = await save(p);
    const asks = async () => [await outcome(() => save(p)),
      await outcome(() => save(p, storeOn(), { bytes: Buffer.from("other") }))];
    expect(await asks()).toEqual([id, "409 conflict"]);
    expect(await outcome(() => save(p, storeOn(), { target: p.second }))).toBe("409 conflict");
    await block(p);
    expect(await asks()).toEqual(["404 not_found", "404 not_found"]);
    await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [p.me]);
    expect(await asks()).toEqual(["403 suspended", "403 suspended"]);
    await signOut(p);
    expect(await asks()).toEqual(["401 unauthorized", "401 unauthorized"]);
    // A target nobody has: the sign-in is still read first.
    expect(await outcome(() => save(p, storeOn(), { target: "fshp_none" }))).toBe("401 unauthorized");
    expect(await stored()).toEqual(ONE);
  });

  it("separates kind, target and bytes in what it compares", async () => {
    const p = await people();
    await save(p, storeOn(), { kind: "trial2", target: "a", bytes: Buffer.from("bc") });
    const shifted = () => save(p, storeOn(), { kind: "trial2", target: "ab", bytes: Buffer.from("c") });
    expect(await outcome(shifted)).toBe("409 conflict");
  });

  it("leaves nothing when the sign-out comes before the decision", async () => {
    const p = await people();
    const pool = at([/INSERT INTO file_bytes/, after(() => signOut(p))]);
    expect(await outcome(() => save(p, storeOn(pool)))).toBe("401 unauthorized");
    expect(await stored()).toEqual(NOTHING);
  });

  it("saves whole when the sign-out comes between the decision and COMMIT", async () => {
    const p = await people();
    const saving = paused(/^COMMIT/, "before");
    const id = save(p, saving.store);
    await until(saving.reached, id);
    await signOut(p);
    saving.go();
    expect(await id).toMatch(/^fil_/);
    expect(await stored()).toEqual(ONE);
  });

  it.each(["COMMIT", "ROLLBACK"] as const)("holds a second save at the day counter until a %s", async (end) => {
    const p = await people();
    const first = paused(/^COMMIT/, "before", end === "ROLLBACK" ? end : undefined);
    const winner = outcome(() => save(p, first.store));
    await until(first.reached, winner);
    const second = outcome(() => save(p));
    await expect.poll(async () => (await suite.pool.query<{ query: string }>(
      "SELECT query FROM pg_stat_activity WHERE $1::int = ANY(pg_blocking_pids(pid))", [first.pid()])).rows[0]?.query,
    { timeout: 800, interval: 20 }).toMatch(/INSERT INTO file_days/).finally(first.go);
    const [a, b] = [await winner, await second];
    expect(b).toMatch(/^fil_/);
    expect(a).toBe(end === "COMMIT" ? b : "503 internal");
    expect(await stored()).toEqual(ONE);
  });

  // A winner that appears after the loser's last look, so that only the unique key tells the loser.
  async function loseAtInsert(p: People, onRollback: () => Promise<unknown> = async () => {}) {
    const id = await save(p);
    const { rows: [row] } = await suite.pool.query("SELECT digest FROM files");
    await suite.pool.query(CLEAR);
    const pool = at([/INSERT INTO files/, async (run) => {
      await suite.pool.query(`WITH b AS (INSERT INTO file_bytes VALUES ($1, $2))
        INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ($1, $3, 'trial', $4, $5, $6)`,
      [id, CONTENT, p.me, KEY, row.digest, CONTENT.length]);
      return run();
    }], [/^ROLLBACK/, after(onRollback)]);
    return { id, answer: await outcome(() => save(p, storeOn(pool))) };
  }

  it("gives the loser at the unique key the winner's id, and keeps nothing of the loser", async () => {
    const { id, answer } = await loseAtInsert(await people());
    expect(answer).toBe(id);
    expect(await stored()).toEqual({ files: 1, bytes: 1, days: 0, uses: 0 });
  });

  it("decides anew in the second look: a block in between is 404", async () => {
    const p = await people();
    expect((await loseAtInsert(p, () => block(p))).answer).toBe("404 not_found");
  });

  it("answers 503 when the winner's file is gone at the second look, and a repeat saves", async () => {
    const p = await people();
    expect((await loseAtInsert(p, () => suite.pool.query("DELETE FROM files"))).answer).toBe("503 internal");
    expect(await stored()).toEqual(NOTHING);
    expect(await save(p)).toMatch(/^fil_/);
  });

  it("answers 503 when the first look saw a file that is gone at the second", async () => {
    const p = await people();
    await save(p);
    const pool = at([/SELECT id, digest FROM files/, after(() => suite.pool.query("DELETE FROM files"))]);
    expect(await outcome(() => save(p, storeOn(pool)))).toBe("503 internal");
    expect(await stored()).toEqual({ files: 0, bytes: 0, days: 1, uses: 1 });
  });

  it("refuses a pair that is not the same any more under the keys", async () => {
    const p = await people();
    let asked = 0;
    const moved: Kind = { ...trial, parties: async (...args) => asked++ ? [p.me] : trial.parties(...args) };
    expect(await outcome(() => save(p, storeOn(suite.pool, moved)))).toBe("404 not_found");
    expect([asked, await stored()]).toEqual([2, NOTHING]);
  });

  it.each([["done", ONE], ["not done", NOTHING]] as const)("answers 503 to a lost COMMIT, %s", async (done, left) => {
    const p = await people();
    const pool = at([/^COMMIT/, async (run) => {
      if (done === "done") await run();
      throw Object.assign(new Error("Connection terminated"), { code: "08006" });
    }]);
    expect(await outcome(() => save(p, storeOn(pool)))).toBe("503 internal");
    await expect.poll(stored).toEqual(left);
    const { rows } = await suite.pool.query("SELECT id FROM files");
    const again = await save(p);
    if (done === "done") expect(again).toBe(rows[0].id);
    expect(await stored()).toEqual(ONE);
  });

  it.each([[/INSERT INTO file_bytes/, "done"], [/INSERT INTO file_days/, "waits"]] as const)(
    "lets a block go beside a save that pauses after %s: %s", async (match, expected) => {
      const p = await people();
      const saving = paused(match, "after");
      const answer = outcome(() => save(p, saving.store));
      await until(saving.reached, answer);
      let pid = 0;
      const blocking = transact(suite.pool, async (db) => {
        pid = (db as unknown as { processID: number }).processID;
        await lockMembership(db, p.me, p.friend);
        await db.query("INSERT INTO blocks VALUES ($1, $2)", [p.friend, p.me]);
      });
      // Either the block is through while the save pauses, or the database says that it waits for that save.
      const waits = async () => (await suite.pool.query<{ yes: boolean }>(
        "SELECT $1::int = ANY(pg_blocking_pids($2)) AS yes", [saving.pid(), pid])).rows[0]!.yes;
      if (expected === "waits") await expect.poll(waits, { timeout: 800, interval: 20 }).toBe(true).finally(saving.go);
      else await expect(Promise.race([blocking.then(() => "done"), delay(800, "waits")])).resolves.toBe("done");
      saving.go();
      await blocking;
      expect(await answer).toMatch(expected === "done" ? /^404 not_found$/ : /^fil_/);
      expect(await stored()).toEqual(expected === "done" ? NOTHING : ONE);
    });

  it("gives back unused a connection that came after 4.8 s, and uses one that came after 4 s", async () => {
    const p = await people();
    const late = (ms: number) => storeOn({ connect: () => delay(ms).then(() => suite.pool.connect()) } as unknown as Pool);
    expect(await outcome(() => save(p, late(4_800)))).toBe("503 internal");
    expect([await stored(), suite.pool.idleCount]).toEqual([NOTHING, suite.pool.totalCount]);
    expect(await save(p, late(4_000))).toMatch(/^fil_/);
  }, 20_000);

  it("ends after 5 s in all", async () => {
    const p = await people();
    // Four short statements: each is within its own cap, and together they are longer than the whole save may take.
    const slow: Kind = { ...trial, use: async (db) => { for (const s of [2, 2, 2]) await db.query(`SELECT pg_sleep(${s})`); } };
    const began = performance.now();
    expect(await outcome(() => save(p, storeOn(suite.pool, slow)))).toBe("503 internal");
    expect(performance.now() - began).toBeLessThan(6_500);
    expect(await stored()).toEqual(NOTHING);
  }, 20_000);

  it.each([["3.5 s", 3_500, 2], ["4.7 s", 4_700, 1]] as const)(
    "holds the 5 s over both attempts: the first takes %s", async (_, first, asks) => {
      const p = await people();
      await save(p);
      const { rows: [row] } = await suite.pool.query("SELECT digest FROM files");
      await suite.pool.query(CLEAR);
      // The first attempt loses at the unique key; the second waits 3 s for its connection.
      const losing = at([/INSERT INTO files/, async (run) => {
        await suite.pool.query(`WITH b AS (INSERT INTO file_bytes VALUES ($1, $2))
          INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ($1, $3, 'trial', $4, $5, $6)`,
        [newOpaqueId("fil"), CONTENT, p.me, KEY, row.digest, CONTENT.length]);
        await delay(first);
        return run();
      }]);
      let asked = 0, used = 0;
      const back = gate();
      const unused = { query: async () => { used++; throw new Error("used"); }, release: back.open };
      const pool = { connect: async () => asked++ ? delay(3_000, unused) : losing.connect() } as unknown as Pool;
      const began = performance.now();
      expect(await outcome(() => save(p, storeOn(pool)))).toBe("503 internal");
      expect(performance.now() - began).toBeLessThan(5_600);
      expect(asked).toBe(asks);
      // A connection that comes after the end goes back, and nothing was run on it.
      if (asks === 2) await back.opened;
      expect(used).toBe(0);
    }, 20_000);

  it("is over at 5 s when a kind waits without a statement: the keys are free and nothing comes later", async () => {
    const p = await people(), go = gate(), ended = gate();
    let late = "not tried";
    const stuck: Kind = { ...trial, use: async (db, owner, target, fileId) => {
      await trial.use(db, owner, target, fileId);
      await Promise.race([go.opened, delay(6_500)]);
      late = await db.query("INSERT INTO uses VALUES ('late')").then(() => "ran", () => "refused");
      ended.open();
    } };
    const began = performance.now();
    expect(await outcome(() => save(p, storeOn(suite.pool, stuck)))).toBe("503 internal");
    expect(performance.now() - began).toBeLessThan(5_600);
    await transact(suite.pool, async (db) => {
      await db.query("SET LOCAL lock_timeout = 1000");
      await lockMembership(db, p.me, p.friend);
    });
    expect(await stored()).toEqual(NOTHING);
    go.open();
    await ended.opened;
    expect([late, await stored()]).toEqual(["refused", NOTHING]);
  }, 20_000);

  it("refuses a kind that names two others, and keeps the pair key when the owner is named too", async () => {
    const p = await people(), q = await people();
    const three: Kind = { ...trial, parties: async () => [p.me, p.friend, q.me] };
    expect(await outcome(() => save(p, storeOn(suite.pool, three)))).toBe("503 internal");
    expect(await stored()).toEqual(NOTHING);
    let block = "not tried";
    const twice: Kind = { ...trial, parties: async () => [p.me, p.friend, p.me], use: async (...args) => {
      await trial.use(...args);
      block = await transact(suite.pool, async (db) => {
        await db.query("SET LOCAL lock_timeout = 200");
        await lockMembership(db, p.me, p.friend);
        return "went through";
      }).catch((error: { code: string }) => error.code);
    } };
    expect(await outcome(() => save(p, storeOn(suite.pool, twice)))).toMatch(/^fil_/);
    expect(block).toBe("55P03");
  });

  it("sees the people change also when a kind hands out one array that it changes", async () => {
    const p = await people(), q = await people();
    const ids = [p.friend];
    let calls = 0;
    const shared: Kind = { ...trial, parties: async () => {
      if (++calls === 2) ids.push(q.me);
      return ids;
    } };
    expect(await outcome(() => save(p, storeOn(suite.pool, shared)))).toBe("404 not_found");
    expect([calls, await stored()]).toEqual([2, NOTHING]);
  });

  it("commits nothing for a refusal that asks for it", async () => {
    const p = await people();
    const commits: Kind = { ...trial, rule: async () => { throw new HttpError(409, "conflict", true); } };
    expect(await outcome(() => save(p, storeOn(suite.pool, commits)))).toBe("409 conflict");
    expect(await stored()).toEqual(NOTHING);
  });

  it("waits 1 s for a lock and leaves nothing half", async () => {
    const p = await people();
    const held = gate(), go = gate();
    const holder = transact(suite.pool, async (db) => {
      await lockAccountForStatus(db, p.me);
      held.open();
      await go.opened;
    });
    await held.opened;
    const began = performance.now();
    const answer = await outcome(() => save(p));
    const waited = performance.now() - began;
    go.open();
    await holder;
    expect(answer).toBe("503 internal");
    expect(waited).toBeGreaterThan(900);
    expect(waited).toBeLessThan(3_000);
    expect(await stored()).toEqual(NOTHING);
  });

  it("keeps only what its own take made, with the bytes as they were taken", async () => {
    const p = await people();
    const elsewhere = storeOn().take("trial", { target: p.friendship, key: KEY, bytes: CONTENT });
    for (const forged of [{ bytes: CONTENT } as unknown as Held, elsewhere])
      expect(await outcome(() => storeOn().keep(forged, p.session))).toBe("503 internal");
    expect(await stored()).toEqual(NOTHING);
    const store = storeOn(), bytes = Buffer.from(CONTENT);
    const held = store.take("trial", { target: p.friendship, key: KEY, bytes });
    bytes.fill(0);
    await store.keep(held, p.session);
    expect((await suite.pool.query("SELECT bytes FROM file_bytes")).rows).toEqual([{ bytes: CONTENT }]);
  });

  it("lets no content, key or digest out of a refusal", async () => {
    const p = await people();
    await save(p);
    const { rows: [{ digest }] } = await suite.pool.query("SELECT digest FROM files");
    await suite.pool.query(CLEAR);
    const written: unknown[] = [], errors: HttpError[] = [];
    const spies = [process.stdout, process.stderr].map((stream) =>
      vi.spyOn(stream, "write").mockImplementation((chunk) => written.push(String(chunk)) > 0));
    const refused = (...kinds: Kind[]) =>
      save(p, storeOn(suite.pool, ...kinds)).catch((error: HttpError) => errors.push(error));
    try {
      for (const [table, rule] of [["file_bytes", "octet_length(bytes) < 2"], ["files", "size < 2"]]) {
        await suite.pool.query(`ALTER TABLE ${table} ADD CONSTRAINT refuse_row CHECK (${rule})`);
        await refused();
        // The control: the database itself does show the row.
        if (table === "files") {
          const raw = await suite.pool.query(`INSERT INTO files (id, owner_id, kind, upload_key, digest, size)
            VALUES ('x', $1, 'trial', $2, $3, 27)`, [p.me, KEY, digest]).catch((error: unknown) => error);
          expect((raw as { detail: string }).detail).toContain(KEY);
        }
        await suite.pool.query(`ALTER TABLE ${table} DROP CONSTRAINT refuse_row`);
      }
      await refused({ ...trial, rule: async () => {
        throw Object.assign(new HttpError(404, "not_found"), { cause: CONTENT.toString() });
      } });
      await refused({ ...trial, use: async () => { throw new Error(CONTENT.toString()); } });
    } finally {
      spies.forEach((spy) => spy.mockRestore());
    }
    expect(errors.map((error) => error.message)).toEqual(["internal", "internal", "not_found", "internal"]);
    const seen = errors.map((error) => inspect(error, { showHidden: true, depth: 8 })).join() + written.join();
    const secrets = ["PRIVATE", CONTENT.toString("hex").slice(0, 14), "50 52 49 56", "SECRETKEY", digest as string];
    for (const secret of secrets) expect(seen).not.toContain(secret);
  });
});
