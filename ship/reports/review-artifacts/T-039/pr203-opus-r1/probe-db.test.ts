// Real Postgres on loopback. Touches only databases named in this run.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { after, before, it } from "node:test";

import { Client } from "pg";

import { isolatedStorage, withBackend } from "../../scripts/e2e-backend.js";
import { dropIsolatedDatabase, readProcessStartTime } from "../../scripts/phone-test-cleanup.js";

const newName = () => `yaarian_e2e_${randomBytes(12).toString("hex")}`;
const urlFor = (db: string) => {
  const url = new URL(isolatedStorage(newName()).DATABASE_URL);
  url.pathname = `/${db}`;
  return url.href;
};
const admin = new Client({ connectionString: urlFor("postgres"), connectionTimeoutMillis: 2_500 });
const exists = async (db: string) =>
  (await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [db])).rowCount === 1;

before(async () => { await admin.connect(); });
after(async () => { await admin.end(); });

for (const kind of ["sync", "async"] as const) {
  it(`onProcessStarted throws (${kind}): real child and real database are gone`, async () => {
    let db = ""; let pid = 0; let seen = false;
    await assert.rejects(withBackend(async () => { throw new Error("must not run"); }, {
      onDatabasePlanned: async (name) => { db = name; assert.equal(await exists(name), false); },
      onProcessStarted: kind === "sync"
        ? (p) => { pid = p; throw new Error("hook failed"); }
        : async (p) => { pid = p; seen = await exists(db); throw new Error("hook failed"); },
    }), /hook failed/);
    if (kind === "async") assert.equal(seen, true);
    assert.ok(pid > 0);
    assert.equal(readProcessStartTime(pid), null, "child still there");
    assert.equal(await exists(db), false, "database still there");
  });
}

it("full start and stop with the real backend, custom options", async () => {
  let db = ""; let pid = 0; let ran = false;
  await withBackend(async (base) => {
    ran = (await fetch(new URL("/health", base))).ok;
  }, {
    liveKitUrl: "ws://127.0.0.1:17880", warmupMinMessagesEach: "1", callRingTimeoutSeconds: "60", liveKitTokenTtlSeconds: "30",
    onDatabasePlanned: (name) => { db = name; }, onProcessStarted: (p) => { pid = p; },
  });
  assert.equal(ran, true);
  assert.equal(readProcessStartTime(pid), null);
  assert.equal(await exists(db), false);
});

it("drop refuses a database that somebody uses, then drops it", async () => {
  const db = newName();
  await admin.query(`CREATE DATABASE "${db}"`);
  const user = new Client({ connectionString: urlFor(db) });
  await user.connect();
  try {
    await assert.rejects(dropIsolatedDatabase(db), /being accessed/);
    assert.equal((await user.query("SELECT 1 AS one")).rows[0].one, 1);
  } finally {
    await user.end();
  }
  await dropIsolatedDatabase(db);
  assert.equal(await exists(db), false);
});

it("drop of a planned database that was never created counts as clean", async () => {
  await dropIsolatedDatabase(newName());
});

it("drop when Postgres cannot be reached rejects and does not hang", async () => {
  await assert.rejects(dropIsolatedDatabase(newName(), () =>
    new Client({ connectionString: "postgresql://x@127.0.0.1:1/postgres", connectionTimeoutMillis: 2_500 })), /ECONNREFUSED/);
});
