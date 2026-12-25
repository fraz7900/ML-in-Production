// T-041 S7 P12: two app runtimes against a real backend. This file sets the run up (own database, accounts, practice calls
// switched on only there); the runtimes and their checks are in apps/mobile/e2e/practice.e2e.ts, which jest runs.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { randomBytes, randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import { ProfileCard, RegisterRequest, RegisterResponse } from "@yaarian/shared";
import { Redis } from "ioredis";
import { Client } from "pg";

import { isolatedStorage, withBackend } from "./e2e-backend.js";
import { HttpClient, success } from "./e2e-client.js";

/** How long an unanswered request lives in this run. The app side waits it out. */
const requestTtlSeconds = 10;
let database: string | undefined;

async function register(base: URL, label: string) {
  const handle = label + randomBytes(5).toString("hex").replace(/\d/g, (digit) => "ghijklmnop".charAt(Number(digit)));
  const account = success(await new HttpClient(base).request({ method: "POST", path: "/v1/accounts",
    body: RegisterRequest.parse({ handle, installId: randomUUID(), clientVersion: "1.0.0", declaredAdult: true,
      acceptedTermsVersion: "2026-12-16" }) }, RegisterResponse), "register");
  success(await new HttpClient(base, account.sessionToken).request({ method: "PUT", path: "/v1/me/profile",
    body: { interests: [], languages: ["en"] } }, ProfileCard), "save a profile");
  return { accountId: account.accountId, handle, token: account.sessionToken };
}

/**
 * The server's limits are per account and minute, and the app side does many minutes' worth: a POST here deletes this
 * run's own counters.
 */
async function limitClearer(redisPrefix: string) {
  const redis = new Redis(isolatedStorage(redisPrefix).REDIS_URL);
  const server = createServer((_request, response) => {
    void redis.keys(`${redisPrefix}:limit:*`).then((keys) => (keys.length > 0 ? redis.del(...keys) : 0))
      .then(() => response.writeHead(204).end(), () => response.writeHead(500).end());
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address !== null && typeof address !== "string", "no port for the limit clearer");
  return {
    url: `http://127.0.0.1:${address.port}/`,
    close: async () => {
      server.closeAllConnections();
      server.close();
      await redis.quit();
    },
  };
}

async function runApps(base: URL, redisPrefix: string): Promise<void> {
  const accounts = [];
  for (const label of ["alice", "bob", "carol", "dave"]) accounts.push(await register(base, label));
  const admin = new Client({ connectionString: isolatedStorage(redisPrefix).DATABASE_URL });
  const limits = await limitClearer(redisPrefix);
  try {
    await admin.connect();
    // No route confirms an address yet, and no route switches the kind on.
    await admin.query("UPDATE accounts SET email_confirmed_at = now()");
    const on = await admin.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    assert.equal(on.rowCount, 1, "the switch for practice calls is missing");

    const jest = spawn(process.execPath, [fileURLToPath(new URL("../node_modules/jest/bin/jest.js", import.meta.url)),
      "--config", "e2e/jest.config.cjs", "--runInBand", "e2e/practice"], {
      cwd: fileURLToPath(new URL("../apps/mobile/", import.meta.url)),
      env: { ...process.env, YAARIAN_APP_E2E: JSON.stringify({ baseUrl: base.origin, limitsUrl: limits.url, requestTtlSeconds, accounts }) },
      stdio: "inherit",
    });
    const [code] = await once(jest, "exit");
    assert.equal(code, 0, "the app side failed");

    const live = await admin.query("SELECT count(*)::int AS live FROM calls WHERE state IN ('ringing', 'accepted')");
    assert.equal(live.rows[0]?.live, 0, "a call was left that nobody ends");
    console.log("PASS no live call is left in the database");
  } finally {
    await admin.end();
    await limits.close();
  }
}

await withBackend(async (base) => {
  assert(database !== undefined, "this check needs its own database: unset YAARIAN_E2E_BASE_URL");
  await runApps(base, database);
}, {
  onDatabasePlanned: (name) => { database = name; },
  settings: {
    TALK_REQUEST_TTL_SECONDS: String(requestTtlSeconds),
    TALK_REQUESTS_PER_DAY: "1000",
    TALK_REQUESTS_PER_PERSON_PER_DAY: "100",
    TALK_OPEN_FOR_RECIPIENT: "100",
    TALK_SHOWN_PER_RECIPIENT_PER_DAY: "1000",
  },
});
