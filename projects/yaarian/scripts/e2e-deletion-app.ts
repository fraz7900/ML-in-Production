// T-051 J1: deleting one's own account, from the app's own client and session to the real server. This file sets the run up
// (own database, invitation codes required, a lowest app version) and does what only an operator or the database can; the
// phones and their checks are in apps/mobile/e2e/deletion.e2e.ts, which jest runs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

import { Redis } from "ioredis";
import { Client } from "pg";

import { createInvitation } from "../services/backend/src/auth/invitations.js";
import { isolatedStorage, withBackend } from "./e2e-backend.js";

/** The app's own version passes; the run's "old app" says a lower one. */
const lowestVersion = "0.1.0";
let database: string | undefined;

async function operator(redisPrefix: string) {
  const storage = isolatedStorage(redisPrefix);
  const admin = new Client({ connectionString: storage.DATABASE_URL });
  const holder = new Client({ connectionString: storage.DATABASE_URL });
  const redis = new Redis(storage.REDIS_URL);
  await admin.connect();
  await holder.connect();
  const acts: Record<string, (id: string) => Promise<unknown>> = {
    // The server's limits are per minute, and this run does many minutes' worth: only its own counters go.
    limits: async () => {
      const keys = await redis.keys(`${redisPrefix}:limit:*`);
      return keys.length > 0 ? redis.del(...keys) : 0;
    },
    invitation: () => createInvitation(admin as unknown as Parameters<typeof createInvitation>[0], 600),
    // A second phone of the same person: a sign-in of its own.
    session: async (id) => {
      const token = `yr1_${randomBytes(32).toString("base64url")}`;
      await admin.query(`INSERT INTO sessions VALUES (encode(sha256(convert_to($1, 'UTF8')), 'hex'), $2,
        now() + interval '1 day')`, [token, id]);
      return token;
    },
    suspend: (id) => admin.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [id]),
    account: async (id) => (await admin.query(`SELECT status, (SELECT count(*)::int FROM account_erasures e
      WHERE e.account_id = a.id) AS erasures FROM accounts a WHERE id = $1`, [id])).rows[0],
    // Somebody holds the call's row, so that a deletion cannot finish in its time.
    hold: async (id) => {
      await holder.query("BEGIN");
      return holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [id]);
    },
    release: () => holder.query("ROLLBACK"),
  };
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://operator");
    const act = acts[url.pathname.slice(1)];
    void Promise.resolve(act?.(url.searchParams.get("id") ?? "")).then(
      (result) => response.writeHead(act ? 200 : 404).end(JSON.stringify({ result: result ?? null })),
      () => response.writeHead(500).end(),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address !== null && typeof address !== "string", "no port for the operator");
  return {
    url: `http://127.0.0.1:${address.port}/`,
    admin,
    close: async () => {
      server.closeAllConnections();
      server.close();
      await redis.quit();
      await holder.end();
      await admin.end();
    },
  };
}

async function runPhones(base: URL, redisPrefix: string): Promise<void> {
  const staff = await operator(redisPrefix);
  try {
    const jest = spawn(process.execPath, [fileURLToPath(new URL("../node_modules/jest/bin/jest.js", import.meta.url)),
      "--config", "e2e/jest.config.cjs", "--runInBand", "e2e/deletion"], {
      cwd: fileURLToPath(new URL("../apps/mobile/", import.meta.url)),
      env: { ...process.env, YAARIAN_APP_E2E: JSON.stringify({ baseUrl: base.origin, operatorUrl: staff.url }) },
      stdio: "inherit",
    });
    const [code] = await once(jest, "exit");
    assert.equal(code, 0, "the app side failed");
    const live = await staff.admin.query("SELECT count(*)::int AS live FROM calls WHERE state IN ('ringing', 'accepted')");
    assert.equal(live.rows[0]?.live, 0, "a call was left that nobody ends");
    console.log("PASS no live call is left in the database");
  } finally {
    await staff.close();
  }
}

await withBackend(async (base) => {
  assert(database !== undefined, "this check needs its own database: unset YAARIAN_E2E_BASE_URL");
  await runPhones(base, database);
}, {
  onDatabasePlanned: (name) => { database = name; },
  callRingTimeoutSeconds: "30",
  settings: { INVITATION_REQUIRED: "true", MIN_CLIENT_VERSION: lowestVersion },
});
