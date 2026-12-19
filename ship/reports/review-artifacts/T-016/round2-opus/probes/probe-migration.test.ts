import { readdir, readFile } from "node:fs/promises";

import { newOpaqueId } from "@yaarian/shared";
import { RoomServiceClient } from "livekit-server-sdk";
import { Pool } from "pg";
import { expect, it } from "vitest";

import { readConfig } from "./config.js";
import { migrate } from "./db.js";
import { liveKitMedia, retryRoomCleanup } from "./rooms/media.js";

// Round-2 Opus probe: migration 008 upgrades existing rows; cleanup reconciles them with no timer.
const log = (record: object) => { process.stdout.write(`PROBE ${JSON.stringify(record)}\n`); };
const RELEASE = `
  WITH released AS (
    UPDATE room_provisioning SET state = 'released', released_at = clock_timestamp(), updated_at = clock_timestamp()
    WHERE call_id = $1 AND nonce = $2 AND state IN ('sending', 'ambiguous') RETURNING call_id
  ), cleanup AS (
    UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id IN (SELECT call_id FROM released) RETURNING call_id
  )
  UPDATE calls SET room_retry_at = clock_timestamp() WHERE id IN (SELECT call_id FROM released) AND state = 'accepted'`;

it("PROBE-F migration 008 upgrade of existing rows and timer-free reconciliation", async () => {
  const base = readConfig();
  const url = new URL(base.DATABASE_URL);
  url.pathname = "/yaarian_t009_test";
  const schema = `r2opus_mig_${newOpaqueId("s").toLowerCase().replaceAll("-", "_")}`.slice(0, 60);
  const owner = new Pool({ connectionString: url.href });
  await owner.query(`CREATE SCHEMA ${schema}`);
  url.searchParams.set("options", `-c search_path=${schema}`);
  const pool = new Pool({ connectionString: url.href });
  const config = readConfig({ ...process.env, DATABASE_URL: url.href });
  const liveKit = new RoomServiceClient(config.LIVEKIT_URL, config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const directory = new URL("../migrations/", import.meta.url);
  const files = (await readdir(directory)).filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
  const apply = async (file: string) => {
    await pool.query(await readFile(new URL(file, directory), "utf8"));
    await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
  };
  const ids = { legacy: newOpaqueId("call"), plainCleanup: newOpaqueId("call"), acceptedPending: newOpaqueId("call"),
    endedArrived: newOpaqueId("call") };
  const arrivedNonce = newOpaqueId("room");
  try {
    await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
    for (const file of files.filter((name) => name < "006")) await apply(file);
    const insertCall = (id: string, state: string) => pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state,
      created_at, ring_expires_at) VALUES ($1, 'fshp_x', 'acct_a', 'acct_b_' || $1, $2, now(), now() + interval '1 minute')`, [id, state]);
    await pool.query("SET session_replication_role = replica");
    await insertCall(ids.legacy, "ended");
    await insertCall(ids.plainCleanup, "ended");
    await pool.query("INSERT INTO room_cleanup (call_id, recheck_after) VALUES ($1, now())", [ids.legacy]);
    await pool.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [ids.plainCleanup]);
    await apply(files.find((name) => name.startsWith("006"))!);
    await apply(files.find((name) => name.startsWith("007"))!);
    await insertCall(ids.acceptedPending, "accepted");
    await insertCall(ids.endedArrived, "ended");
    await pool.query("INSERT INTO room_provisioning (call_id, nonce, kind) VALUES ($1, $2, 'accept')", [ids.acceptedPending, newOpaqueId("room")]);
    await pool.query("INSERT INTO room_provisioning (call_id, nonce, kind) VALUES ($1, $2, 'accept')", [ids.endedArrived, arrivedNonce]);
    await pool.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [ids.endedArrived]);
    await pool.query("SET session_replication_role = origin");
    // The create for endedArrived did arrive before the upgrade: LiveKit has the room with the nonce.
    await liveKit.createRoom({ name: ids.endedArrived, metadata: arrivedNonce, emptyTimeout: 60, maxParticipants: 2 });

    await migrate(pool);
    const applied = (await pool.query("SELECT filename FROM schema_migrations ORDER BY 1")).rows.map((row) => row.filename);
    const states = (await pool.query("SELECT call_id, nonce, state, updated_at IS NOT NULL AS has_updated FROM room_provisioning ORDER BY call_id")).rows;
    const view = (await pool.query("SELECT call_id, status, provisioning_state FROM room_reconciliation ORDER BY call_id")).rows;
    let defaultRejected = false;
    await pool.query("SET session_replication_role = replica");
    await pool.query("INSERT INTO room_provisioning (call_id, nonce, kind) VALUES ('call_nostate', 'n_nostate', 'accept')")
      .catch(() => { defaultRejected = true; });
    await pool.query("SET session_replication_role = origin");

    let warnings = 0;
    const services = { pool, config, media: liveKitMedia(config), warnRoomCleanup: () => { warnings++; } };
    await pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp()");
    await retryRoomCleanup(services);
    const afterPass = {
      cleanup: (await pool.query("SELECT call_id, attempts FROM room_cleanup ORDER BY call_id")).rows,
      provisioning: (await pool.query("SELECT call_id, state FROM room_provisioning ORDER BY call_id")).rows,
      arrivedRoomOnLiveKit: (await liveKit.listRooms([ids.endedArrived])).length,
    };
    const legacyNonce = (await pool.query("SELECT nonce FROM room_provisioning WHERE call_id = $1", [ids.legacy])).rows[0]?.nonce;
    await pool.query(RELEASE, [ids.legacy, legacyNonce]);
    await pool.query(RELEASE, [ids.legacy, legacyNonce]);
    await retryRoomCleanup(services);
    const afterRelease = {
      cleanup: (await pool.query("SELECT call_id FROM room_cleanup ORDER BY call_id")).rows,
      provisioning: (await pool.query("SELECT call_id, state FROM room_provisioning ORDER BY call_id")).rows,
    };
    log({ probe: "F", ids, applied, states, view, nullStateInsertRejected: defaultRejected, afterPass, afterRelease, warnings });
    expect(states.every((row: { state: string }) => row.state === "ambiguous")).toBe(true);
    expect(defaultRejected).toBe(true);
  } finally {
    await liveKit.deleteRoom(ids.endedArrived).catch(() => undefined);
    await pool.end();
    await owner.query(`DROP SCHEMA ${schema} CASCADE`);
    await owner.end();
  }
}, 30_000);
