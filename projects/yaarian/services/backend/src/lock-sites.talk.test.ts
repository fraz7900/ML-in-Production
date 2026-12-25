// T-041 S6a0 (design section 9 "Locks"): the talk keys in the lock-site scan (S0-13) and in the database.
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lockTalkKeys, transact } from "./db.js";
import { s0Violations } from "./lock-sites.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));

describe("talk keys in the lock-site scan (S0-13)", () => {
  const fn = (name: string, ...body: string[]) => `export async function ${name}(db, a, b) {\n${body.join("\n")}\n}\n`;
  const PAIR = 'await lockPairKeys(db, [a, b], "shared");';
  const TALK = "await lockTalkKeys(db, a, b);";
  const ROW = 'await db.query("SELECT id FROM talk_requests WHERE requester = $1 FOR UPDATE", [a]);';
  // The scan follows callees by name, so the fixtures use names that production code does not (`create` is `Object.create`).
  const found = (file: string, text: string) => s0Violations(new Map(production()).set(file, text)).map(({ rule }) => rule);

  it("accepts the create: pair keys, talk keys, then the rows", () => {
    expect(s0Violations(production())).toEqual([]);
    expect(found("talk/x.ts", fn("askToTalk", PAIR, TALK, ROW))).toEqual([]);
  });

  it.each([
    ["after a row lock", [PAIR, ROW, TALK], "after a row lock"],
    ["after a write", [PAIR, 'await db.query("UPDATE talk_requests SET status = $1", [a]);', TALK], "after a row lock"],
    ["before the pair keys", [TALK, PAIR], ["behind the talk keys", "after the pair keys"]],
    ["without the pair keys", [TALK], "after the pair keys"],
    ["for one person only, twice named", [PAIR, "await lockTalkKeys(db, a, a);"], "two different people"],
    ["for one person only", [PAIR, "await lockTalkKeys(db, a);"], "two different people"],
    ["twice", [PAIR, TALK, TALK], "taken twice"],
    ["beside the call key", [PAIR, TALK, 'await lockCallKey(db, [a, b], "shared");'], "beside the call key"],
  ])("refuses the talk keys %s", (_, body, why) => {
    expect(found("talk/x.ts", fn("askToTalk", ...body))).toEqual([why].flat().map((part) => expect.stringContaining(part)));
  });

  // F-T-041-1881 to 1884.
  it.each([
    ["behind them: other pair keys", [PAIR, TALK, 'await lockPairKeys(db, [a, c], "shared");'], "behind the talk keys"],
    ["behind them: an exclusive pair key", [PAIR, TALK, "await lockMembership(db, a, c);"], "behind the talk keys"],
    ["behind them: an account key", [PAIR, TALK, "await lockAccountForStatus(db, a);"], "behind the talk keys"],
    ["behind them: a notice key", [PAIR, TALK, "await lockNoticeKey(db, [a, b]);"], "behind the talk keys"],
    ["behind them: the call and its keys", [PAIR, TALK, "await lockCall(db, c);"], "behind the talk keys"],
    ["for others than the pair keys", ['await lockPairKeys(db, [a, c], "shared");', TALK], "the people of the pair keys"],
    ["after the pair keys of one", ['await lockPairKeys(db, [a], "shared");', TALK], "the people of the pair keys"],
    ["behind them: a shared account key written out", [PAIR, TALK, 'await db.query("SELECT pg_advisory_xact_lock_shared(0, $1)", [a]);'],
      "behind the talk keys"],
    ["behind them: a shared pair key written out", [PAIR, TALK, 'await db.query("SELECT pg_advisory_xact_lock_shared($1, $2)", [a, b]);'],
      "behind the talk keys"],
    ["after a table lock", [PAIR, 'await db.query("LOCK TABLE talk_requests");', TALK], "after a row lock"],
    ["after a merge", [PAIR, 'await db.query("MERGE INTO talk_requests t USING x ON true");', TALK], "after a row lock"],
    ["after an insert", [PAIR, 'await db.query("INSERT INTO talk_requests (id) VALUES ($1)", [a]);', TALK], "after a row lock"],
    ["after a delete", [PAIR, 'await db.query("DELETE FROM talk_requests");', TALK], "after a row lock"],
    ["after a row lock with a comment in it",
      [PAIR, 'await db.query("SELECT id FROM talk_requests FOR /* x */ UPDATE");', TALK], "after a row lock"],
  ])("refuses the talk keys %s", (_, body, why) => {
    expect(found("talk/x.ts", fn("askToTalk", ...body))).toContainEqual(expect.stringContaining(why));
  });

  it.each([
    ["members", ['await lockPairKeys(db, [ask.me, ask.to], "shared");', "await lockTalkKeys(db, ask.me, ask.to);"]],
    ["elements", ['await lockPairKeys(db, people, "shared");', "await lockTalkKeys(db, people[0], people[1]);"]],
    ["marked as there", [PAIR, "await lockTalkKeys(db, b!, a!);"]],
    ["on lines of their own", [PAIR, "await lockTalkKeys(\n  db,\n  a,\n  b,\n);"]],
  ])("accepts two people named as %s", (_, body) => expect(found("talk/x.ts", fn("askToTalk", ...body))).toEqual([]));

  it("reads a statement kept in a constant, and follows calls and other names", () => {
    const rows = 'const ROWS = `SELECT id FROM talk_requests FOR UPDATE`;\n';
    expect(found("talk/x.ts", rows + fn("askToTalk", PAIR, "await db.query<Row>(ROWS, [a]);", TALK)))
      .toEqual([expect.stringContaining("after a row lock")]);
    expect(found("talk/x.ts", rows + fn("askToTalk", PAIR, TALK, "await one(db, ROWS, [a]);"))).toEqual([]);
    // A key kept in a constant counts where it is passed (F-T-041-1985).
    const share = 'const SHARE = "SELECT pg_advisory_xact_lock_shared(0, $1)";\n';
    expect(found("talk/x.ts", share + fn("askToTalk", PAIR, TALK, "await db.query(SHARE, [a]);")))
      .toEqual([expect.stringContaining("behind the talk keys")]);
    // One that stands behind a function is none of its statements (F-T-041-1923).
    expect(found("talk/x.ts", fn("early", "await one(db, 'SELECT 1');") + rows + fn("askToTalk", PAIR, "await early(db);", TALK)))
      .toEqual([]);
    expect(found("talk/x.ts", fn("tidy", ROW) + fn("askToTalk", PAIR, "await tidy(db, a);", TALK)))
      .toEqual([expect.stringContaining("after a row lock")]);
    expect(found("talk/x.ts", fn("ring", "await lockCallKey(db, [a, b]);") + fn("askToTalk", PAIR, TALK, "await ring(db);")))
      .toContainEqual(expect.stringContaining("beside the call key"));
    const alias = 'import { lockTalkKeys as k } from "../db.js";\n';
    expect(found("calls/x.ts", alias + fn("askToTalk", PAIR, "await k(db, a, b);")))
      .toContainEqual(expect.stringContaining("in talk/ only"));
    expect(found("talk/x.ts", 'const KEY = "SELECT pg_advisory_xact_lock_shared(lock_seq, 0) FROM accounts";\n'))
      .toContainEqual(expect.stringContaining("outside lockTalkKeys"));
  });

  it("keeps them out of a notice job and out of the path that ends a call", () => {
    expect(found("talk/x.ts", fn("askToTalk", "await lockNoticeKey(db, [a, b]);", TALK)))
      .toContainEqual(expect.stringContaining("S0-7"));
    const terminal = production().get("calls/terminal.ts")!;
    expect(found("calls/terminal.ts", terminal.replace(/(async function lockTerminalCall\b[^\n]*\n)/, `$1${TALK}\n`)))
      .toContainEqual(expect.stringContaining("S0-9 a call read or terminal path"));
  });

  it("refuses a helper with a second, shared call beside the right one", () => {
    const db = production().get("db.ts")!;
    const helper = /export async function lockTalkKeys[\s\S]*?\n}\n/.exec(db)![0];
    const second = helper.replace(/\n}\n$/, '\n  await db.query("SELECT pg_advisory_xact_lock_shared($1::int, 0)", [a]);\n}\n');
    expect(found("db.ts", db.replace(helper, second))).toContainEqual(expect.stringContaining("in ascending order"));
  });

  it("follows the callers of a function that takes them", () => {
    const keys = fn("takeKeys", PAIR, TALK);
    expect(found("talk/x.ts", keys + fn("askToTalk", "await takeKeys(db, a, b);", ROW))).toEqual([]);
    expect(found("talk/x.ts", keys + fn("askToTalk", ROW, "await takeKeys(db, a, b);"))).toEqual([expect.stringContaining("after a row lock")]);
    expect(found("talk/x.ts", keys + fn("askToTalk", TALK.replace("db, a, b", "db, b, a"), "await takeKeys(db, a, b);")))
      .toEqual(expect.arrayContaining([expect.stringContaining("taken twice")]));
  });

  it("refuses them outside talk/, and the key shape outside its helper", () => {
    expect(found("calls/x.ts", fn("askToTalk", PAIR, TALK))).toEqual([expect.stringContaining("in talk/ only")]);
    for (const mode of ["lock", "lock_shared"]) {
      expect(found("talk/x.ts", fn("askToTalk", `await db.query("SELECT pg_advisory_xact_${mode}($1::int, 0)", [a]);`)))
        .toContainEqual(expect.stringContaining("outside lockTalkKeys"));
    }
  });

  it.each([
    ["descending", "ORDER BY lock_seq", "ORDER BY lock_seq DESC"],
    ["descending, spaced out", "ORDER BY lock_seq", "ORDER BY lock_seq  DESC"],
    ["for the first key only", "of seqs) await", "of seqs.slice(0, 1)) await"],
    ["reversed", "of seqs) await", "of seqs.reverse()) await"],
    ["shared", "xact_lock($1::int, 0)", "xact_lock_shared($1::int, 0)"],
  ])("refuses a helper that takes them %s", (_, from, to) => {
    const db = production().get("db.ts")!;
    const helper = /export async function lockTalkKeys[\s\S]*?\n}\n/.exec(db)![0];
    expect(helper).toContain(from);
    expect(found("db.ts", db.replace(helper, helper.replace(from, to))))
      .toContainEqual(expect.stringContaining("in ascending order"));
  });
});

describe.skipIf(skipDbTests)("lockTalkKeys in the database (requires compose)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);

  async function account() {
    const id = `acct_${randomUUID()}`;
    const row = await suite.pool.query<{ lock_seq: number }>(
      "INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $2, '2026-12-16', true) RETURNING lock_seq",
      [id, id.slice(0, 24)]);
    return { id, seq: row.rows[0]!.lock_seq };
  }
  const held = async (db: PoolClient) => (await db.query(`SELECT classid::int, objid::int, objsubid, mode, granted FROM pg_locks
    WHERE locktype = 'advisory' AND pid = pg_backend_pid() ORDER BY classid`)).rows;
  const key = (seq: number) => ({ classid: seq, objid: 0, objsubid: 2, mode: "ExclusiveLock", granted: true });

  it("takes (lock_seq, 0) exclusive for each of the two, and nothing for an id with no account", async () => {
    const [x, y] = [await account(), await account()];
    await transact(suite.pool, async (db) => {
      await lockTalkKeys(db, y.id, x.id);
      expect(await held(db)).toEqual([key(x.seq), key(y.seq)]);
    });
    await transact(suite.pool, async (db) => {
      await lockTalkKeys(db, x.id, "acct_missing");
      expect(await held(db)).toEqual([key(x.seq)]);
    });
  });

  it("asks for the lower key first, whichever person is named first", async () => {
    const [low, high] = [await account(), await account()];
    const [holder, taker] = [await suite.pool.connect(), await suite.pool.connect()];
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock($1::int, 0)", [low.seq]);
      await taker.query("BEGIN");
      const pid = (await taker.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!.pid;
      const taking = lockTalkKeys(taker, high.id, low.id);
      await expect.poll(async () => (await holder.query(
        "SELECT classid::int, granted FROM pg_locks WHERE locktype = 'advisory' AND pid = $1", [pid])).rows)
        .toEqual([{ classid: low.seq, granted: false }]);
      await holder.query("COMMIT");
      await taking;
      expect(await held(taker)).toEqual([key(low.seq), key(high.seq)]);
    } finally {
      await holder.query("ROLLBACK");
      await taker.query("ROLLBACK");
      holder.release();
      taker.release();
    }
  });
});
