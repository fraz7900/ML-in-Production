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
    ["before the pair keys", [TALK, PAIR], "after the pair keys"],
    ["without the pair keys", [TALK], "after the pair keys"],
    ["for one person only, twice named", [PAIR, "await lockTalkKeys(db, a, a);"], "two different people"],
    ["for one person only", [PAIR, "await lockTalkKeys(db, a);"], "two different people"],
    ["twice", [PAIR, TALK, TALK], "taken twice"],
    ["beside the call key", [PAIR, TALK, 'await lockCallKey(db, [a, b], "shared");'], "beside the call key"],
  ])("refuses the talk keys %s", (_, body, why) => {
    expect(found("talk/x.ts", fn("askToTalk", ...body))).toEqual([expect.stringContaining(why)]);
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
