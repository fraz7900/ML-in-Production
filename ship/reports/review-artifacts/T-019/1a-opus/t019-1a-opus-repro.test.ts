// T-019.1a Opus second review (round 1) reproductions. Findings F-T-019-451.. (see 1a-round1-opus.json).
// Expected at d27f1c5: the F-T-019-451 test FAILS; every other test PASSES at head and kills a mutant that the
// slice's own tests let survive (listed per test).
import { readdir, readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { newOpaqueId } from "@yaarian/shared";
import { TokenVerifier } from "livekit-server-sdk";
import { Pool, type PoolClient } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

import { readConfig } from "./config.js";
import { migrate, transact } from "./db.js";
import { liveKitMedia, reserveProvisioning, sendFenced, type Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const servers: Server[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  }));
});

async function serve(handler: Parameters<typeof createServer>[1]) {
  const server = createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return (server.address() as AddressInfo).port;
}

const config = readConfig({ NODE_ENV: "test", DEPLOY_ENV: "test" });
const mediaFor = (port: number) => liveKitMedia(readConfig({
  NODE_ENV: "test", DEPLOY_ENV: "test", LIVEKIT_URL: `ws://127.0.0.1:${port}`,
}));

async function replying(reply: unknown) {
  const grants: unknown[] = [];
  const verifier = new TokenVerifier(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const port = await serve((request, response) => {
    request.resume();
    request.on("end", () => {
      void verifier.verify(String(request.headers.authorization).replace(/^Bearer /, "")).then((claims) => {
        grants.push(claims.video);
        response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(reply));
      });
    });
  });
  return { media: mediaFor(port), grants };
}

describe("T-019.1a transport gaps (no DB)", () => {
  // Kills mutant partSidNoMin (participant sid: z.string()).
  it("F-T-019-453: rejects a participant entry with an empty SID", async () => {
    const { media } = await replying({ participants: [{ identity: "cp_1", sid: "" }] });
    await expect(media.participants("call_a")).rejects.toThrow();
  });

  // Kills mutant partIdentOpt (identity optional).
  it("F-T-019-453: rejects a participant entry with no identity", async () => {
    const { media } = await replying({ participants: [{ sid: "PA_1" }] });
    await expect(media.participants("call_a")).rejects.toThrow();
  });

  // Kills mutants removeWideGrant and partsWideGrant (extra roomCreate/roomList on the admin grant).
  it("F-T-019-454: ListParticipants and RemoveParticipant carry exactly the room-scoped admin grant", async () => {
    const { media, grants } = await replying({ participants: [] });
    await media.participants("call_a");
    await media.remove("call_a", "cp_1");
    expect(grants).toEqual([{ roomAdmin: true, room: "call_a" }, { roomAdmin: true, room: "call_a" }]);
  });

  // Kills mutant occupiedLoose (occupied back on z.unknown()).
  it("F-T-019-455: occupied fails closed on a malformed participant entry", async () => {
    const { media } = await replying({ participants: [{ identity: "cp_1" }] });
    await expect(media.occupied("call_a")).rejects.toThrow();
  });

  // FAILS at d27f1c5: real LiveKit v1.14.1 always sends the array (raw-empty.out), so a 200 reply without it is
  // malformed; `.default([])` reads it as "no rooms" / "no participants", which section 4.2 would take as complete.
  it("F-T-019-458: a 200 reply missing the rooms or participants array is malformed, not an empty list", async () => {
    const { media } = await replying({});
    await expect(media.rooms(["call_a"])).rejects.toThrow();
    await expect(media.participants("call_a")).rejects.toThrow();
  });

  // Kills mutant noTimeout (AbortSignal.timeout removed). RPC_TIMEOUT_MS is 2 s.
  it("F-T-019-456: rooms, participants and remove give up on a server that never answers", async () => {
    const port = await serve((request) => { request.resume(); });
    const media = mediaFor(port);
    const started = Date.now();
    const results = await Promise.allSettled([media.rooms(["call_a"]), media.participants("call_a"),
      media.remove("call_a", "cp_1")]);
    expect(results.map((result) => result.status)).toEqual(["rejected", "rejected", "rejected"]);
    expect(Date.now() - started).toBeLessThan(4_000);
  }, 10_000);

  it("F-T-019-456: rooms gives up on a reply whose body stalls after the headers", async () => {
    const port = await serve((request, response) => {
      request.resume();
      response.writeHead(200, { "content-type": "application/json" });
      response.write("{\"rooms\":[");
    });
    const started = Date.now();
    await expect(mediaFor(port).rooms(["call_a"])).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(4_000);
  }, 10_000);
});

async function insertCall(client: Pool | PoolClient, state = "accepted") {
    const [a, b] = [newOpaqueId("acct"), newOpaqueId("acct")].sort((x, y) => (x < y ? -1 : 1)) as [string, string];
    const friendship = newOpaqueId("fr");
    const call = newOpaqueId("call");
    for (const id of [a, b]) {
      await client.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1,$2,'2026-12-16',true)",
        [id, `rv_${newOpaqueId("h").slice(-12).toLowerCase()}`]);
    }
    await client.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1,$2,$3,clock_timestamp())",
      [friendship, a, b]);
    await client.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
      VALUES ($1,$2,$3,$4,$5,clock_timestamp(),clock_timestamp() + interval '60 seconds',clock_timestamp())`,
    [call, friendship, a, b, state]);
    return call;
}

describe.skipIf(skipDbTests)("T-019.1a gaps against Postgres", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { db = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await db?.close(); }, 15_000);

  // FAILS at d27f1c5: sendFenced discards the SID that media.open now returns, so calls/ (slice 1b, which may not
  // touch rooms/) cannot store the SID of the room it just created.
  it("F-T-019-451: sendFenced hands the CreateRoom SID back to its caller", async () => {
    const id = await insertCall(db.pool);
    const attempt = await transact(db.pool, (client) => reserveProvisioning(client, id, "accept"));
    const fake = { open: async () => "RM_created" } as unknown as Media;
    const sent = await sendFenced({ pool: db.pool, media: fake }, id, attempt.nonce);
    expect(sent).toMatchObject({ sid: "RM_created" });
  });

  // PASSES at d27f1c5 and pins real behaviour that contradicts the Media.participants comment ("An error (including
  // an absent room) is never an empty list"): LiveKit v1.14.1 answers 200 with an empty list for an absent room.
  it("F-T-019-457: against the real LiveKit, participants() of a never-created room is an empty list", async () => {
    const media = liveKitMedia(db.config);
    expect(await media.participants(`call_t019_1a_review_never_${newOpaqueId("r")}`)).toEqual([]);
  });
});

describe.skipIf(skipDbTests)("F-T-019-452: migration 010 on a database that already has calls and cleanup rows", () => {
  const url = new URL(readConfig().DATABASE_URL);
  const schema = `rv_mig_${newOpaqueId("s").slice(-10).toLowerCase().replaceAll("-", "_")}`;
  let owner: Pool;
  let pool: Pool;

  beforeAll(async () => {
    // Same test database as test-db.ts; created there if absent by the other suites, so create it here too.
    url.searchParams.delete("options");
    url.pathname = "/postgres";
    const admin = new Pool({ connectionString: url.href });
    try {
      if (!(await admin.query("SELECT 1 FROM pg_database WHERE datname = 'yaarian_t009_test'")).rowCount) {
        await admin.query("CREATE DATABASE yaarian_t009_test").catch(() => undefined);
      }
    } finally {
      await admin.end();
    }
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

  it("applies 001-009, inserts live rows, then migrate() adds only null generation columns", async () => {
    const directory = new URL("../migrations/", import.meta.url);
    const files = (await readdir(directory)).filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
    expect(files.at(-1)).toBe("010_room_generation.sql");
    await pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
    for (const file of files.filter((name) => name < "010")) {
      await pool.query(await readFile(new URL(file, directory), "utf8"));
      await pool.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
    }
    const live = await insertCall(pool);
    await pool.query("UPDATE calls SET room_ready_at = clock_timestamp(), room_provisioned_once = true WHERE id = $1", [live]);
    const ended = await insertCall(pool, "ended");
    await pool.query("INSERT INTO room_cleanup (call_id) VALUES ($1)", [ended]);
    const before = (await pool.query("SELECT * FROM calls ORDER BY id")).rows;

    await migrate(pool);

    const after = (await pool.query("SELECT * FROM calls ORDER BY id")).rows;
    expect(after).toEqual(before.map((row: object) => ({ ...row, room_nonce: null, room_sid: null })));
    expect((await pool.query("SELECT call_id, stale_sid FROM room_cleanup")).rows).toEqual([{ call_id: ended, stale_sid: null }]);
    await migrate(pool); // idempotent second start
  });
});
