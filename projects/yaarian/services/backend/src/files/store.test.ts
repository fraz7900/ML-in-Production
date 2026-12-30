// T-056 A3: the store saves a file once and whole. Its kinds here exist only in this suite, in its own schema.
import { createServer, type AddressInfo, type Socket } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import { newOpaqueId } from "@yaarian/shared";
import { Pool, type PoolClient } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "../app.js";
import { lockAccountForStatus, lockMembership, transact } from "../db.js";
import { checkedFriendship } from "../friends.js";
import { HttpError } from "../http.js";
import { createLogging } from "../logging.js";
import { skipDbTests } from "../test-db.js";
import type { Kind } from "./kinds.js";
import { createFileStore, mark, type Change } from "./store.js";
import { after, at, block, CLEAR, CONTENT, gate, KEY, NOTHING, ONE, outcome, people, save, signOut, stored,
  storeOn, suite, trial, useStoreSuite } from "./test-store.js";

const key = (n: number) => `SECRETKEY_SECRETKEY_0${n}`;

describe.skipIf(skipDbTests)("T-056 A3: the file store", () => {
  useStoreSuite();
  afterEach(() => { vi.restoreAllMocks(); });

  // A store with a total of so many bytes, and the lines it writes to the log, as the server writes them.
  function sized(total: number, kind: Kind = trial, pool: Pool = suite.pool) {
    const lines: string[] = [];
    const warn = createLogging((line) => lines.push(line)).warnNotice;
    return { lines, store: createFileStore({ pool, kinds: [kind], maxTotalMb: total / 2 ** 20, warn }) };
  }
  // A file of so many bytes that is already there, without a count.
  async function filled(owner: string, size: number) {
    const id = newOpaqueId("fil");
    await suite.pool.query(`WITH b AS (INSERT INTO file_bytes VALUES ($1, decode(repeat('00', $3::int), 'hex')))
      INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ($1, $2, 'trial', $1, '', $3::int)`,
    [id, owner, size]);
    return id;
  }
  // A closed account in the same line as `member`.
  async function lineOf(member: string) {
    const closed = newOpaqueId("acct");
    await suite.pool.query("UPDATE accounts SET line_id = gen_random_uuid() WHERE id = $1", [member]);
    await suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, closed_at, line_id)
      SELECT $1, $1, '2026-12-16', true, 'closed', now(), line_id FROM accounts WHERE id = $2`, [closed, member]);
    return closed;
  }
  const marked = (id: string, change: Change) => transact(suite.pool, (db) => mark(db, id, change));
  const row = async (id: string) => (await suite.pool.query<Record<"removed_at" | "replaced_at" | "taken_down_at", Date | null>>(
    "SELECT removed_at, replaced_at, taken_down_at FROM files WHERE id = $1", [id])).rows[0]!;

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

  it("leaves nothing when the sign-out comes before the decision", async () => {
    const p = await people();
    const pool = at([/INSERT INTO file_bytes/, after(() => signOut(p))]);
    expect(await outcome(() => save(p, storeOn(pool)))).toBe("401 unauthorized");
    expect(await stored()).toEqual(NOTHING);
  });

  it("gives back unused a connection that came after 4.8 s, and uses one that came after 3 s", async () => {
    const p = await people();
    const late = (ms: number) => storeOn({ connect: () => delay(ms).then(() => suite.pool.connect()) } as unknown as Pool);
    expect(await outcome(() => save(p, late(4_800)))).toBe("503 internal");
    expect([await stored(), suite.pool.idleCount]).toEqual([NOTHING, suite.pool.totalCount]);
    expect(await save(p, late(3_000))).toMatch(/^fil_/);
  }, 20_000);

  // The clock of the save stands and only the test moves it, so the limit is exact on every computer.
  it.each([["connection", 1_000, 1, ONE], ["connection", 500, 1, ONE], ["connection", 499, 1, NOTHING],
    ["connection", 480, 1, NOTHING], ["second ask", 1_500, 2, NOTHING], ["second ask", 500, 2, NOTHING],
    ["second ask", 499, 1, NOTHING], ["second ask", 480, 1, NOTHING]] as const)(
    "judges the %s with %i ms left", async (what, left, asks, kept) => {
    const p = await people(), clock = vi.spyOn(performance, "now").mockReturnValue(0);
    const move = () => clock.mockReturnValue(5_000 - left);
    const first = what === "connection" ? suite.pool : at([/INSERT INTO files/, async () => (move(), { rowCount: 0 })]);
    let asked = 0, sent: unknown[] = [];
    const connect = async () => {
      if (what === "connection") move();
      const client = await (asked++ ? suite.pool : first).connect();
      if (what === "connection") sent = vi.spyOn(client, "query").mock.calls;
      return client;
    };
    expect(await outcome(() => save(p, storeOn({ connect } as unknown as Pool))))
      .toMatch(kept === ONE ? /^fil_/ : /^503 internal$/);
    // Read now: the look at what is stored takes this connection from the pool again.
    const ran = sent.length > 0;
    expect([asked,await stored(), suite.pool.idleCount]).toEqual([asks, kept, suite.pool.totalCount]);
    // A connection that is refused goes back with no statement run on it (F-T-056-461).
    if (what === "connection") expect(ran).toBe(kept === ONE);
  });

  // The first attempt loses for real, at a key with other content: 409 says that the second connection was used.
  it.each([[500, "409 conflict"], [499, "503 internal"]] as const)(
    "judges the second connection that comes with %i ms left by the same limit", async (left, said) => {
      const p = await people(), clock = vi.spyOn(performance, "now").mockReturnValue(0);
      const losing = at([/INSERT INTO files/, async (run) => {
        await suite.pool.query(`WITH b AS (INSERT INTO file_bytes VALUES ($1, $2))
          INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ($1, $3, 'trial', $4, repeat('0', 64), $5)`,
        [newOpaqueId("fil"), CONTENT, p.me, KEY, CONTENT.length]);
        return run();
      }]);
      let asked = 0, sent: unknown[] = [];
      const connect = async () => {
        if (!asked++) return losing.connect();
        clock.mockReturnValue(5_000 - left);
        const client = await suite.pool.connect();
        sent = vi.spyOn(client, "query").mock.calls;
        return client;
      };
      expect(await outcome(() => save(p, storeOn({ connect } as unknown as Pool)))).toBe(said);
      // A refused connection goes back with no statement run on it (F-T-056-554).
      expect(sent.length > 0).toBe(left === 500);
      expect([asked, suite.pool.idleCount]).toEqual([2, suite.pool.totalCount]);
    });

  it("ends after 5 s in all", async () => {
    const p = await people();
    // Three short statements: each is within its own cap, and together they are longer than the whole save may take.
    const slow: Kind = { ...trial, use: async (db) => { for (const s of [2, 2, 2]) await db.query(`SELECT pg_sleep(${s})`); } };
    const began = performance.now();
    expect(await outcome(() => save(p, storeOn(suite.pool, slow)))).toBe("503 internal");
    expect(performance.now() - began).toBeLessThan(6_500);
    expect(await stored()).toEqual(NOTHING);
  }, 20_000);

  it.each([["2.5 s", 2_500, 2], ["4.55 s", 4_550, 1]] as const)(
    "holds the 5 s over both attempts: the first takes %s", async (_, first, asks) => {
      const p = await people();
      await save(p);
      const { rows: [row] } = await suite.pool.query("SELECT digest FROM files");
      await suite.pool.query(CLEAR);
      // The first attempt loses at the unique key, `first` ms after the save began, however long its connection took.
      // The second waits 4 s for its connection.
      let began = 0, lost = false; const over = gate();
      const losing = at([/^ROLLBACK/, (run) => run().finally(over.open)], [/INSERT INTO files/, async (run) => {
        await suite.pool.query(`WITH b AS (INSERT INTO file_bytes VALUES ($1, $2))
          INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ($1, $3, 'trial', $4, $5, $6)`,
        [newOpaqueId("fil"), CONTENT, p.me, KEY, row.digest, CONTENT.length]);
        await delay(first - (performance.now() - began));
        const result = await run() as { rowCount: number };
        lost = result.rowCount === 0; if (performance.now() - began > 5_000) over.open(); // too late for a ROLLBACK
        return result;
      }]);
      let asked = 0, used = 0;
      const back = gate();
      const unused = { query: async () => { used++; throw new Error("used"); }, release: back.open };
      const pool = { connect: async () => asked++ ? delay(4_000, unused) : losing.connect() } as unknown as Pool;
      began = performance.now();
      const answer = await outcome(() => save(p, storeOn(pool)));
      const ms = performance.now() - began;
      // Judged when the lost attempt is rolled back and, a turn later, the second one is decided. First: reached.
      await over.opened.then(() => delay(0));
      expect([lost, asked]).toEqual([true, asks]);
      expect(answer).toBe("503 internal");
      expect(ms).toBeLessThan(5_600);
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
    const twice: Kind = { ...trial, parties: async () => [p.me, p.friend, p.me, p.friend], use: async (...args) => {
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

  it("takes no key of the others when a kind names two of them", async () => {
    const p = await people(), q = await people(), held = gate(), go = gate();
    const holding = transact(suite.pool, async (db) => {
      await lockAccountForStatus(db, q.me);
      held.open();
      await go.opened;
    });
    await held.opened;
    await signOut(p);
    const three: Kind = { ...trial, parties: async () => [p.me, p.friend, q.me] };
    expect(await outcome(() => save(p, storeOn(suite.pool, three))).finally(go.open)).toBe("401 unauthorized");
    await holding;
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


  it("does not let a refusal of `parties` answer ahead of the sign-in", async () => {
    const p = await people();
    const refuses: Kind = { ...trial, parties: async () => { throw new HttpError(409, "conflict"); } };
    const ask = (kind: Kind = refuses) => outcome(() => save(p, storeOn(suite.pool, kind)));
    expect(await ask()).toBe("409 conflict");
    // Refused once, then naming two people: their keys are not held.
    let asked = 0;
    const once: Kind = { ...trial, parties: async (...args) =>
      asked++ ? trial.parties(...args) : refuses.parties(...args) };
    expect(await ask(once)).toBe("404 not_found");
    await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [p.me]);
    expect(await ask()).toBe("403 suspended");
    await signOut(p);
    expect(await ask()).toBe("401 unauthorized");
    // What is not a refusal stays an error of the server, also when only the first call meets it.
    let calls = 0;
    const breaks: Kind = { ...trial, parties: async (...args) => {
      if (!calls++) throw new Error("broken");
      return trial.parties(...args);
    } };
    expect(await ask(breaks)).toBe("503 internal");
    expect(await stored()).toEqual(NOTHING);
  });

  it("does not let too many people answer ahead of the sign-in", async () => {
    const p = await people(), q = await people();
    const three: Kind = { ...trial, parties: async () => [p.me, p.friend, q.me] };
    await signOut(p);
    expect(await outcome(() => save(p, storeOn(suite.pool, three)))).toBe("401 unauthorized");
    expect(await stored()).toEqual(NOTHING);
  });

  it("keeps the log's word for a full and for a silent pool of files", async () => {
    const sockets: Socket[] = [], lines: string[] = [];
    const silent = createServer((socket) => sockets.push(socket));
    await new Promise<void>((done) => silent.listen(0, "127.0.0.1", done));
    const limits = { max: 1, connectionTimeoutMillis: 100 };
    // Its first connect has to go through, also on a slow computer.
    const full = new Pool({ ...limits, connectionTimeoutMillis: 1_000, connectionString: suite.config.DATABASE_URL });
    const mute = new Pool({ ...limits, host: "127.0.0.1", port: (silent.address() as AddressInfo).port });
    const app = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, pool: suite.pool,
      log: (line) => lines.push(line) });
    for (const [url, pool] of [["/v1/probe-full", full], ["/v1/probe-silent", mute]] as const) {
      app.get(url, async () => {
        const store = storeOn(pool);
        const held = store.take("trial2", { target: "t", key: KEY, bytes: CONTENT });
        return store.keep(held, { accountId: newOpaqueId("acct"), tokenHash: "none" });
      });
    }
    let busy: PoolClient | undefined;
    try {
      busy = await full.connect();
      for (const url of ["/v1/probe-full", "/v1/probe-silent"]) {
        expect((await app.inject({ method: "GET", url })).statusCode).toBe(503);
      }
      const words = lines.map((line) => JSON.parse(line) as { route?: string; error?: string })
        .filter(({ route }) => route).map(({ route, error }) => `${route} ${error}`);
      expect(words).toEqual(["/v1/probe-full database_pool_full", "/v1/probe-silent database_no_answer"]);
    } finally {
      busy?.release();
      await app.close();
      await full.end();
      await mute.end();
      for (const socket of sockets) socket.destroy();
      silent.close();
    }
  });

  it("answers for the sign-in and the ban when a block already refuses `parties`", async () => {
    const p = await people();
    // As a kind built on `checkedFriendship` begins: after a block it refuses before it names anybody.
    const friendly: Kind = { ...trial, parties: async (db, owner, target) => {
      const row = await checkedFriendship(db, target, owner);
      return [row.account_a, row.account_b];
    } };
    const ask = () => outcome(() => save(p, storeOn(suite.pool, friendly)));
    await block(p);
    await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [p.me]);
    expect(await ask()).toBe("403 suspended");
    await signOut(p);
    expect(await ask()).toBe("401 unauthorized");
    expect(await stored()).toEqual(NOTHING);
  });

  it("takes the kind's new files of a day, counted for the line with its closed accounts", async () => {
    const p = await people(), closed = await lineOf(p.me), theirs = await lineOf(p.friend);
    // 8 of 10 are used by the line. Yesterday's, another kind's and another line's do not count.
    await suite.pool.query(`INSERT INTO file_days (owner_id, kind, day, n)
      SELECT owner, kind, DATE '2026-01-02' - ago, n FROM (VALUES ($1, 'trial', 0, 8),
        ($1, 'trial', 1, 99), ($1, 'trial2', 0, 99), ($2, 'trial', 0, 99)) AS v (owner, kind, ago, n)`, [closed, theirs]);
    // Every save is counted under that one day, so that midnight cannot fall between two of them.
    await suite.pool.query(`CREATE FUNCTION one_day() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN NEW.day := DATE '2026-01-02'; RETURN NEW; END $$;
      CREATE TRIGGER one_day BEFORE INSERT ON file_days FOR EACH ROW EXECUTE FUNCTION one_day()`);
    try {
      const first = await save(p);
      expect(await outcome(() => save(p, storeOn(), { key: key(2) }))).toMatch(/^fil_/);
      expect(await outcome(() => save(p, storeOn(), { key: key(3) }))).toBe("429 rate_limited");
      expect(await save(p)).toBe(first);
      expect(await stored()).toMatchObject({ files: 2, bytes: 2, uses: 2, days: 8 + 99 + 99 + 99 + 2 });
    } finally {
      await suite.pool.query("DROP TRIGGER one_day ON file_days; DROP FUNCTION one_day()");
    }
  });

  it("gives a line 2 % of the total, closed accounts counted, another line not", async () => {
    const p = await people(), closed = await lineOf(p.me), theirs = await lineOf(p.friend);
    const { store } = sized(10_000); // the share is 200 bytes
    await filled(theirs, 500);
    await filled(closed, 200 - CONTENT.length);
    const first = await save(p, store);
    const over = () => save(p, store, { key: key(2), bytes: Buffer.alloc(1) });
    expect(await outcome(over)).toBe("429 rate_limited");
    expect(await save(p, store)).toBe(first);
    expect(await stored()).toMatchObject({ files: 3, days: 1, uses: 1 });
  });

  it.each([["a kind of the last tenth", true, 10_000], ["any other kind", false, 9_000]] as const)(
    "fills the store for %s to its limit and not one byte more", async (_, lastTenth, limit) => {
      const p = await people();
      const { store, lines } = sized(10_000, { ...trial, lastTenth });
      await filled(p.friend, limit - CONTENT.length);
      const first = await save(p, store);
      const over = () => outcome(() => save(p, store, { key: key(2), bytes: Buffer.alloc(1) }));
      expect([await over(), await over()]).toEqual(["503 files_full", "503 files_full"]);
      expect(await save(p, store)).toBe(first);
      expect(await stored()).toMatchObject({ files: 2, days: 1, uses: 1 });
      // Each word once, with nothing beside it.
      expect(lines).toEqual(['{"error":"files_nearly_full"}\n', '{"error":"files_full"}\n']);
    });

  it("says nearly full from 80 % on, and not below", async () => {
    const p = await people();
    const { store, lines } = sized(10_000);
    await filled(p.friend, 8_000 - CONTENT.length - 1);
    await save(p, store);
    expect(lines).toEqual([]);
    await save(p, store, { key: key(2), bytes: Buffer.alloc(1) });
    expect(lines).toEqual(['{"error":"files_nearly_full"}\n']);
  });

  it("answers a saved file with its id also when the word about it cannot be said", async () => {
    const p = await people(), said: string[] = [];
    await filled(p.friend, 8_000);
    const warn = (code: string) => { said.push(code); throw new Error("no log"); };
    const store = createFileStore({ pool: suite.pool, kinds: [trial], maxTotalMb: 10_000 / 2 ** 20, warn });
    const id = await outcome(() => save(p, store));
    expect([said, await stored()]).toMatchObject([["files_nearly_full"], { files: 2, uses: 1 }]);
    // A file's id, and the id of this person's row, and no other.
    expect(id).toMatch(/^fil_/);
    expect((await suite.pool.query("SELECT id FROM files WHERE owner_id = $1", [p.me])).rows).toEqual([{ id }]);
  });

  it("refuses with files_full also when the word about it cannot be said", async () => {
    const p = await people(), said: string[] = [];
    await filled(p.friend, 10_000);
    const warn = (code: string) => { said.push(code); throw new Error("no log"); };
    const store = createFileStore({ pool: suite.pool, kinds: [trial], maxTotalMb: 10_000 / 2 ** 20, warn });
    expect(await outcome(() => save(p, store))).toBe("503 files_full");
    expect([said, await stored()]).toMatchObject([["files_full"], { files: 1, uses: 0 }]);
  });

  it("sums with the day that the counter gave, not with the clock's", async () => {
    // As if midnight had passed between the two: the counter's row is a day behind the clock.
    await suite.pool.query(`CREATE FUNCTION day_before() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN NEW.day := NEW.day - 1; RETURN NEW; END $$;
      CREATE TRIGGER day_before BEFORE INSERT ON file_days FOR EACH ROW EXECUTE FUNCTION day_before()`);
    try {
      const p = await people(), store = storeOn(suite.pool, { ...trial, perDay: 1 });
      await save(p, store);
      expect(await outcome(() => save(p, store, { key: key(2) }))).toBe("429 rate_limited");
    } finally {
      await suite.pool.query("DROP TRIGGER day_before ON file_days; DROP FUNCTION day_before()");
    }
  });

  it("sets a mark once, the person's only for the owner, and empties only the takedown", async () => {
    const p = await people();
    const id = await save(p);
    const all = async (...changes: Change[]) => {
      const answers: string[] = [];
      for (const change of changes) answers.push(await marked(id, change));
      return answers;
    };
    const remove: Change = { change: "remove", owner: p.me }, replace: Change = { change: "replace", owner: p.me };
    const down: Change = { change: "takeDown" }, undo: Change = { change: "restore" };
    expect(await all({ ...remove, owner: p.friend }, { ...replace, owner: p.friend })).toEqual(["no_file", "no_file"]);
    expect(await all(down, undo, undo, down)).toEqual(["set", "set", "stood", "set"]);
    expect(await all(remove, replace)).toEqual(["set", "set"]);
    const before = await row(id);
    expect(await all(remove, replace, down)).toEqual(["stood", "stood", "stood"]);
    expect(await row(id)).toEqual(before);
    expect(await all(undo)).toEqual(["set"]);
    expect(await save(p)).toBe(id);
    expect(await row(id)).toEqual({ ...before, taken_down_at: null });
    const none = newOpaqueId("fil");
    expect(await Promise.all([remove, replace, down, undo].map((change) => marked(none, change))))
      .toEqual(["no_file", "no_file", "no_file", "gone"]);
    const broken = { query: async () => { throw new Error(CONTENT.toString()); } } as unknown as PoolClient;
    expect(await outcome(() => mark(broken, id, down))).toBe("503 internal");
  });

  it.each([["removed_at", "47 hours 59 minutes", "set"], ["removed_at", "48 hours 1 minute", "gone"],
    ["replaced_at", "48 hours 1 minute", "gone"], ["taken_down_at", "71 hours 59 minutes", "set"],
    ["taken_down_at", "72 hours 1 minute", "gone"], ["replaced_at = now(), removed_at", "48 hours 1 minute", "gone"]])(
    "undoes a takedown only before the earliest deadline: %s for %s is %s", async (column, age, expected) => {
      const id = await filled((await people()).me, 5);
      await suite.pool.query("UPDATE files SET taken_down_at = now() WHERE id = $1", [id]);
      await suite.pool.query(`UPDATE files SET ${column} = now() - $2::interval WHERE id = $1`, [id, age]);
      expect(await marked(id, { change: "restore" })).toBe(expected);
      expect((await row(id)).taken_down_at === null).toBe(expected === "set");
    });

  it("judges the 72 hours when it has the row, not before it waited for it", async () => {
    const id = await filled((await people()).me, 5), held = gate(), go = gate();
    await suite.pool.query("UPDATE files SET taken_down_at = clock_timestamp() - interval '71 hours 59 minutes 56 seconds'");
    const ask = async (sql: string, ...v: number[]) => (await suite.pool.query<{ yes: boolean }>(sql, v)).rows[0]!.yes;
    let holder = 0, undo = 0; const pid = (db: PoolClient) => (db as unknown as { processID: number }).processID;
    const holding = transact(suite.pool, async (db) => {
      holder = pid(db); await db.query("SELECT 1 FROM files FOR UPDATE");
      held.open();
      await go.opened;
    });
    await held.opened;
    const restored = transact(suite.pool, (db) => (undo = pid(db), mark(db, id, { change: "restore" })));
    try {
      await expect.poll(() => ask("SELECT $1::int = ANY(pg_blocking_pids($2)) AS yes", holder, undo), { timeout: 3_500 })
        .toBe(true);
      const due = "SELECT taken_down_at <= clock_timestamp() - interval '72 hours' AS yes FROM files";
      expect(await ask(due)).toBe(false);
      await expect.poll(() => ask(due), { timeout: 5_000 }).toBe(true);
    } finally {
      go.open();
      await holding;
    }
    expect([await restored, await ask("SELECT taken_down_at IS NOT NULL AS yes FROM files")]).toEqual(["gone", true]);
  }, 20_000);

  it("gives a save whose key is there when the sums are made that file's id, at any limit", async () => {
    const p = await people(), id = await save(p);
    const { rows: [first] } = await suite.pool.query("SELECT digest FROM files");
    await suite.pool.query(CLEAR);
    // As across midnight UTC, where no day counter holds the loser back: the sums have the winner's file in them.
    const pool = at([/WITH members AS/, async (run) => {
      await suite.pool.query(`WITH b AS (INSERT INTO file_bytes VALUES ($1, $2))
        INSERT INTO files (id, owner_id, kind, upload_key, digest, size) VALUES ($1, $3, 'trial', $4, $5, $6)`,
      [id, CONTENT, p.me, KEY, first.digest, CONTENT.length]);
      return run();
    }]);
    const { lines, store } = sized(CONTENT.length * 50, trial, pool); // the share is one such file
    expect(await outcome(() => save(p, store))).toBe(id);
    expect(lines).toEqual([]);
  });

  it("marks with the database's clock", async () => {
    const id = await filled((await people()).me, 5);
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2000-01-01T00:00:00Z") });
    try {
      await marked(id, { change: "takeDown" });
    } finally {
      vi.useRealTimers();
    }
    const recent = "SELECT 1 FROM files WHERE id = $1 AND taken_down_at > now() - interval '1 minute'";
    expect((await suite.pool.query(recent, [id])).rowCount).toBe(1);
  });
});
