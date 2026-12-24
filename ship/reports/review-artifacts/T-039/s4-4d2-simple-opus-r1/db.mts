/** The recorder's one statement against a real schema of its own on the local test Postgres. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";
import { runDatabaseConfig } from "../../projects/yaarian/scripts/phone-record-io.ts";
import { recordCall } from "../../projects/yaarian/scripts/phone-recorder.ts";

const { Client } = createRequire(`${process.cwd()}/package.json`)("pg");
const source = readFileSync("scripts/phone-recorder.ts", "utf8");
const [, first, second] = /const SERVER_SQL = "([^"]+)"\s*\+ "([^"]+)"/.exec(source)!;
const sql = first! + second!;
console.log(sql);

const d = await isolatedDatabase();
console.log("my schema", d.redisPrefix);
const { options, ...config } = runDatabaseConfig(`yaarian_e2e_${"a".repeat(24)}`);
const url = new URL(d.config.DATABASE_URL);
url.searchParams.set("options", `${url.searchParams.get("options")} ${options}`);
const open = async () => {
  const client = new Client({ ...config, connectionString: url.href });
  await client.connect();
  return client;
};
const write = await d.pool.connect();
const reader = await open();
try {
  // Foreign keys are not what is tried here, so no accounts and friendships are made.
  await write.query("SET session_replication_role = replica");
  let pair = 0;
  const add = (id: string, state: string, at: string, accepted: string | null) => write.query(
    "INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at) VALUES ($1, $2, $3, $4, $5, $6, $6, $7)",
    [id, `fr_${++pair}`, `acc_a${pair}`, `acc_b${pair}`, state, at, accepted]);
  const look = async (name: string) => {
    const { rows } = await reader.query(sql);
    console.log(name, JSON.stringify(rows));
    return rows as Array<Record<string, unknown>>;
  };
  let rows = await look("no call, no block");
  assert.deepEqual(rows, [{ blocks: 0, state: null, created_at: null, accepted_at: null }]);
  await write.query("INSERT INTO blocks (blocker, target) VALUES ('acc_a', 'acc_b')");
  rows = await look("no call, a block");
  assert.deepEqual([rows.length, rows[0]!.blocks, rows[0]!.state], [1, 1, null]);
  await write.query("DELETE FROM blocks");
  await add("call_1", "ended", "2026-12-24T01:00:00.250Z", "2026-12-24T01:00:05Z");
  rows = await look("one call");
  assert.deepEqual([rows.length, rows[0]!.state, rows[0]!.accepted_at instanceof Date], [1, "ended", true]);
  await add("call_3", "ringing", "2026-12-24T01:10:00Z", null);
  await add("call_2", "accepted", "2026-12-24T01:05:00Z", "2026-12-24T01:05:03Z");
  await write.query("INSERT INTO blocks (blocker, target) VALUES ('acc_b', 'acc_a')");
  rows = await look("three calls, a block the other way");
  assert.deepEqual(rows.map((row) => [row.blocks, row.state]), [[1, "ended"], [1, "accepted"], [1, "ringing"]]);
  await write.query("INSERT INTO blocks (blocker, target) VALUES ('acc_a', 'acc_b')");
  rows = await look("a block each way");
  assert.deepEqual([rows.length, rows[0]!.blocks], [3, 2]);
  await assert.rejects(reader.query("DELETE FROM blocks"), /read-only/);

  // The block and the end of the call in one transaction, while the statement is asked again and again.
  await write.query("DELETE FROM blocks");
  let [mixed, looks, going] = [0, 0, true];
  const asking = (async () => {
    while (going) {
      const got = (await reader.query(sql)).rows as Array<Record<string, unknown>>;
      looks += 1;
      if ((Number(got[1]!.blocks) > 0) !== (got[1]!.state === "ended")) mixed += 1;
    }
  })();
  for (let i = 1; i <= 300; i++) {
    await write.query("BEGIN");
    await write.query(i % 2 ? "INSERT INTO blocks (blocker, target) VALUES ('acc_a','acc_b')" : "DELETE FROM blocks");
    await write.query("UPDATE calls SET state = $1 WHERE id = 'call_2'", [i % 2 ? "ended" : "accepted"]);
    await write.query("COMMIT");
  }
  going = false;
  await asking;
  console.log(`${looks} looks beside 300 commits, ${mixed} of a state that never was`);
  assert.equal(mixed, 0);

  // Through recordCall, with the real rows; what the file holds of the server.
  const stop = new AbortController();
  const wrote: string[] = [];
  const began = performance.now();
  const done = recordCall({
    proof: "b", adb: "adb", phones: [], backendBase: new URL("http://127.0.0.1:4000"), database: "x", launched: new Map(), signal: stop.signal, say: () => {},
    execAdb: async () => ({ ok: false, stdout: "", stderr: "", code: 1 }),
  }, {
    now: () => performance.now(), wallMs: () => Date.parse("2026-12-24T01:00:00Z") + performance.now() - began, commit: () => "abc", dir: "/x",
    sleep: (ms, signal) => new Promise((go) => {
      if (signal.aborted) return go();
      const t = setTimeout(go, Math.min(ms, 20));
      signal.addEventListener("abort", () => { clearTimeout(t); go(); }, { once: true });
    }),
    follow: () => ({ done: Promise.resolve(), stop: () => {} }), write: (_p, text) => void wrote.push(text),
    openDatabase: async () => { const client = await open(); return { query: async (q) => (await client.query(q)).rows, end: () => client.end() }; },
  });
  await new Promise((go) => setTimeout(go, 300));
  stop.abort();
  await done;
  const { server } = JSON.parse(wrote.at(-1)!);
  console.log(JSON.stringify(server));
  assert.doesNotMatch(wrote.join(""), /call_\d|acc_|fr_\d/);
  assert.deepEqual([server.asked, server.changes.at(-1).calls.length], ["yes", 3]);
} finally {
  write.release(true);
  await reader.end();
  await d.close();
}
