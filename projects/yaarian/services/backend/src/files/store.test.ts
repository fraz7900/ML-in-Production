// T-056 A3: the store saves a file once and whole. Its kinds here exist only in this suite, in its own schema.
import { setTimeout as delay } from "node:timers/promises";

import { newOpaqueId } from "@yaarian/shared";
import type { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import { lockAccountForStatus, lockMembership, transact } from "../db.js";
import { HttpError } from "../http.js";
import { skipDbTests } from "../test-db.js";
import type { Kind } from "./kinds.js";
import { after, at, block, CLEAR, CONTENT, gate, KEY, NOTHING, ONE, outcome, people, save, signOut, stored,
  storeOn, suite, trial, useStoreSuite } from "./test-store.js";

describe.skipIf(skipDbTests)("T-056 A3: the file store", () => {
  useStoreSuite();
  afterEach(() => { vi.restoreAllMocks(); });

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
  it.each([["connection", 1_000, 1, ONE], ["connection", 480, 1, NOTHING], ["second ask", 1_500, 2, NOTHING],
    ["second ask", 480, 1, NOTHING]] as const)("judges the %s with %i ms left", async (what, left, asks, kept) => {
    const p = await people(), clock = vi.spyOn(performance, "now").mockReturnValue(0);
    const move = () => clock.mockReturnValue(5_000 - left);
    const first = what === "connection" ? suite.pool : at([/INSERT INTO files/, async () => (move(), { rowCount: 0 })]);
    let asked = 0;
    const connect = () => { if (what === "connection") move(); return (asked++ ? suite.pool : first).connect(); };
    expect(await outcome(() => save(p, storeOn({ connect } as unknown as Pool))))
      .toMatch(kept === ONE ? /^fil_/ : /^503 internal$/);
    expect([asked, await stored(), suite.pool.idleCount]).toEqual([asks, kept, suite.pool.totalCount]);
  });

  it("ends after 5 s in all", async () => {
    const p = await people();
    // Four short statements: each is within its own cap, and together they are longer than the whole save may take.
    const slow: Kind = { ...trial, use: async (db) => { for (const s of [2, 2, 2]) await db.query(`SELECT pg_sleep(${s})`); } };
    const began = performance.now();
    expect(await outcome(() => save(p, storeOn(suite.pool, slow)))).toBe("503 internal");
    expect(performance.now() - began).toBeLessThan(6_500);
    expect(await stored()).toEqual(NOTHING);
  }, 20_000);

  it.each([["2.5 s", 2_500, 2], ["4.7 s", 4_700, 1]] as const)(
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
});
