// T-056 A3: rules of the store that hold and that no other test held. Each goes red when its rule is taken out.
import { describe, expect, it } from "vitest";

import { createAppPool } from "../app.js";
import { HttpError } from "../http.js";
import { skipDbTests } from "../test-db.js";
import type { Kind } from "./kinds.js";
import { loose, outcome, people, save, storeOn, suite, useStoreSuite, type People } from "./test-store.js";

// Two kinds that refuse nothing and name no second person: only the store itself can refuse.
const one: Kind = { ...loose, name: "trial" }, two: Kind = loose;

describe.skipIf(skipDbTests)("T-056 A3: the file store's further rules", () => {
  useStoreSuite();

  const put = (p: People, { kind = one.name, target = "t", bytes = Buffer.from("x") } = {}, store = storeOn(undefined, one, two)) =>
    outcome(() => save(p, store, { kind, target, bytes }));
  const set = (p: People, change: string) => suite.pool.query(`UPDATE accounts SET ${change} WHERE id = $1`, [p.me]);

  it("saves nothing under the session of another account", async () => {
    const me = await people(), other = await people();
    const session = { accountId: me.me, tokenHash: other.session.tokenHash };
    expect(await put({ ...me, session })).toBe("401 unauthorized");
  });

  it.each([["banned", "status = 'banned'", "403 suspended"],
    ["closed", "status = 'closed', closed_at = now(), line_id = gen_random_uuid()", "401 unauthorized"]])(
    "saves nothing for a %s account whose session stands", async (_, change, answer) => {
      const me = await people();
      await set(me, change);
      expect(await put(me)).toBe(answer);
    });

  it("holds one key free for another person and for another kind", async () => {
    const me = await people(), other = await people();
    const ids = [await put(me), await put(other), await put(me, { kind: two.name })];
    expect(ids.map((id) => String(id).slice(0, 4))).toEqual(["fil_", "fil_", "fil_"]);
    expect(new Set(ids).size).toBe(3);
  });

  it("does not let the end of a target pass for the start of the bytes", async () => {
    const me = await people();
    await put(me, { target: "a", bytes: Buffer.concat([Buffer.from("b", "utf16le"), Buffer.from("c")]) });
    expect(await put(me, { target: "ab", bytes: Buffer.from("c") })).toBe("409 conflict");
  });

  it("takes two broken strings for two targets", async () => {
    const me = await people();
    await put(me, { target: "\ud800" });
    expect(await put(me, { target: "\ud801" })).toBe("409 conflict");
  });

  it("gives the connection back with its own limit for locks", async () => {
    const pool = createAppPool(suite.config.DATABASE_URL, 1, "t056_gaps");
    try {
      const pid = async () => (await pool.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const before = await pid();
      expect(await put(await people(), {}, storeOn(pool, one))).toMatch(/^fil_/);
      expect(await pid()).toBe(before);
      expect((await pool.query("SHOW lock_timeout")).rows).toEqual([{ lock_timeout: "0" }]);
    } finally { await pool.end(); }
  });

  it("counts the day in UTC, whatever the connection's time zone", async () => {
    // At every moment one of the two zones has another day than UTC.
    // The database's day just before and just after each save: midnight may fall between them.
    const today = async () => (await suite.pool.query<{ day: string }>(
      "SELECT (clock_timestamp() AT TIME ZONE 'UTC')::date::text AS day")).rows[0]!.day;
    for (const zone of ["Etc/GMT-14", "Etc/GMT+12"]) {
      const pool = createAppPool(suite.config.DATABASE_URL, 1, "t056_gaps");
      try {
        await pool.query(`SET TIME ZONE '${zone}'`);
        const p = await people(), before = await today();
        expect(await put(p, {}, storeOn(pool, one))).toMatch(/^fil_/);
        const after = await today();
        const { rows } = await suite.pool.query("SELECT day::text FROM file_days WHERE owner_id = $1", [p.me]);
        expect(rows).toHaveLength(1);
        expect([before, after]).toContain(rows[0].day);
      } finally { await pool.end(); }
    }
  });

  it("passes on a rule's fixed code for the log", async () => {
    const refusing: Kind = { ...one, rule: async () => {
      throw new HttpError(503, "internal", false, "talk_insert_met_row");
    } };
    const error = await save(await people(), storeOn(suite.pool, refusing), { target: "t" })
      .catch((thrown: HttpError) => thrown);
    expect((error as HttpError).logCode).toBe("talk_insert_met_row");
  });
});
