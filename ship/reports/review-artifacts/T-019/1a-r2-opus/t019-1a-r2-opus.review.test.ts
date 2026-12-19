// T-019.1a round-2 Opus delta review reproductions (copy to services/backend/src/, YAARIAN_DB_TESTS=1).
// F-T-019-552: PASSES at 4362354 and FAILS with the migration mutant in mig-mutant.log (010 appended with
//   `DELETE FROM room_provisioning WHERE state = 'ambiguous';`), which the committed F-T-019-452 test lets survive.
// F-T-019-551: PASSES at 4362354 and still passes once a later migration exists (mig-011.log shows the committed
//   test failing on a no-op 011), because it asserts only what 010 must preserve, not that 010 is the last file.
import { readdir, readFile } from "node:fs/promises";

import { newOpaqueId } from "@yaarian/shared";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readConfig } from "./config.js";
import { migrate } from "./db.js";
import { skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("migration 010 keeps every reconciliation record (round-2 Opus)", () => {
  const url = new URL(readConfig().DATABASE_URL);
  const schema = `r2_opus_${newOpaqueId("s").slice(-10).toLowerCase().replaceAll("-", "_")}`;
  let owner: Pool;
  let pool: Pool;

  beforeAll(async () => {
    url.searchParams.delete("options");
    url.pathname = "/yaarian_t009_test";
    owner = new Pool({ connectionString: url.href });
    await owner.query(`CREATE SCHEMA ${schema}`);
    url.searchParams.set("options", `-c search_path=${schema}`);
    pool = new Pool({ connectionString: url.href });
  }, 15_000);

  afterAll(async () => {
    await pool?.end();
    await owner?.query(`DROP SCHEMA ${schema} CASCADE`);
    await owner?.end();
  }, 15_000);

  it("F-T-019-551/552 an ambiguous provisioning record and the operator view survive 010 unchanged", async () => {
    const directory = new URL("../migrations/", import.meta.url);
    const files = (await readdir(directory)).filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
    expect(files).toContain("010_room_generation.sql");
    await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
    for (const file of files.filter((name) => name < "010")) {
      await pool.query(await readFile(new URL(file, directory), "utf8"));
      await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
    }
    await pool.query(`
      INSERT INTO accounts (id, handle, terms_version, declared_adult)
        VALUES ('a', 'r2opusa', '2026-12-16', true), ('b', 'r2opusb', '2026-12-16', true);
      INSERT INTO friendships (id, account_a, account_b, since) VALUES ('fr', 'a', 'b', now());
      INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
        VALUES ('old', 'fr', 'a', 'b', 'ended', now(), now(), now());
      INSERT INTO room_cleanup (call_id, attempts, alerted) VALUES ('old', 9, true);
      INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ('old', 'abc', 'accept', 'ambiguous');
    `);
    const provisioning = async () => (await pool.query("SELECT * FROM room_provisioning")).rows;
    const view = async () => (await pool.query("SELECT * FROM room_reconciliation")).rows;
    const [beforeProvisioning, beforeView] = [await provisioning(), await view()];
    expect(beforeProvisioning).toMatchObject([{ call_id: "old", nonce: "abc", state: "ambiguous" }]);

    await migrate(pool);
    expect(await provisioning()).toEqual(beforeProvisioning);
    expect(await view()).toEqual(beforeView);
    const { rows } = await pool.query("SELECT room_nonce, room_sid FROM calls WHERE id = 'old'");
    expect(rows).toEqual([{ room_nonce: null, room_sid: null }]);
  });
});
