// T-056 A3: the file store beside others: sign-out, a second save, a block, a lost COMMIT, a held lock, a refusal.
import { setTimeout as delay } from "node:timers/promises";
import { inspect } from "node:util";

import { describe, expect, it, vi } from "vitest";

import { lockAccountForStatus, lockMembership, transact } from "../db.js";
import { HttpError } from "../http.js";
import { skipDbTests } from "../test-db.js";
import type { Kind } from "./kinds.js";
import type { Held } from "./store.js";
import { after, at, block, CLEAR, CONTENT, gate, KEY, NOTHING, ONE, outcome, paused, people, save, signOut, stored,
  storeOn, suite, trial, until, useStoreSuite, type People } from "./test-store.js";

describe.skipIf(skipDbTests)("T-056 A3: the file store", () => {
  useStoreSuite();

  it("separates kind, target and bytes in what it compares", async () => {
    const p = await people();
    await save(p, storeOn(), { kind: "trial2", target: "a", bytes: Buffer.from("bc") });
    const shifted = () => save(p, storeOn(), { kind: "trial2", target: "ab", bytes: Buffer.from("c") });
    expect(await outcome(shifted)).toBe("409 conflict");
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
    { timeout: 3_000, interval: 20 }).toMatch(/INSERT INTO file_days/).finally(first.go);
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
      try {
        if (expected === "waits") await expect.poll(waits, { timeout: 800, interval: 20 }).toBe(true);
        else await expect(Promise.race([blocking.then(() => "done"), delay(250, "waits")])).resolves.toBe("done");
      } finally {
        // Also when it failed: nothing of this case goes on into the next one.
        saving.go();
        await Promise.all([blocking, answer]);
      }
      expect(await answer).toMatch(expected === "done" ? /^404 not_found$/ : /^fil_/);
      expect(await stored()).toEqual(expected === "done" ? NOTHING : ONE);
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
