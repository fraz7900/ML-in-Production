import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as pause } from "node:timers/promises";
import { eraseRequestStep } from "../../projects/yaarian/services/backend/src/safety/erase/request-step.ts";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Pool } = require("pg");
const point = process.env.T052_KILL_POINT;
if (point) {
  const pool = new Pool({ connectionString: process.env.T052_KILL_DB });
  const wrapping = Object.assign(Object.create(pool), {
    async connect() {
      const db = await pool.connect();
      return Object.assign(Object.create(db), {
        release: db.release.bind(db),
        async query(query: { text: string }) {
          const result = await db.query(query);
          if (query.text.includes(point)) {
            console.log("ready");
            await new Promise(() => setInterval(() => undefined, 1000));
          }
          return result;
        },
      });
    },
  });
  await eraseRequestStep(wrapping);
  await pool.end();
} else {
  process.env.NODE_ENV = "test";
  process.env.YAARIAN_TEST_DATABASE = "yaarian_t052s3_test";
  const { pool, close } = await isolatedDatabase();
  try {
    await pool.query(`INSERT INTO accounts (id,handle,terms_version,declared_adult) VALUES
      ('kill_a','kill_a','2026-12-16',true), ('kill_b','kill_b','2026-12-16',true)`);
    await pool.query("UPDATE erase_line SET line = now() - interval '48 hours'");
    for (const point of ["UPDATE accounts a SET used", "DELETE FROM friend_requests r", "COMMIT"]) {
      const committed = point === "COMMIT";
      await pool.query("UPDATE accounts SET used = 'no'");
      await pool.query(`INSERT INTO friend_requests (id,sender,recipient,status,intro_prompt_id,created_at,expires_at)
        VALUES ('kill_request','kill_a','kill_b','accepted','new_here',now() - interval '16 days 1 hour',now() - interval '49 hours')`);
      const child = spawn(process.execPath, ["--import", pathToFileURL(require.resolve("tsx")).href, fileURLToPath(import.meta.url)], {
        env: { ...process.env, T052_KILL_POINT: point, T052_KILL_DB: pool.options.connectionString },
        stdio: ["ignore", "pipe", "inherit"],
      });
      const exited = once(child, "exit");
      try {
        await Promise.race([
          once(child.stdout, "data").then(([data]) => assert.equal(String(data).trim(), "ready")),
          exited.then(() => { throw new Error("Worker exited before the fault point"); }),
          pause(5000).then(() => { throw new Error("Worker did not reach the fault point"); }),
        ]);
        assert.ok(child.kill("SIGKILL"));
        assert.deepEqual(await exited, [null, "SIGKILL"]);
        assert.equal((await pool.query("SELECT 1 FROM friend_requests")).rowCount, committed ? 0 : 1);
        assert.deepEqual((await pool.query("SELECT DISTINCT used FROM accounts")).rows,
          [{ used: committed ? "reached" : "no" }]);
        let result = await eraseRequestStep(pool);
        for (let attempt = 0; result === "try_again" && attempt < 10; attempt++) {
          await pause(20);
          result = await eraseRequestStep(pool);
        }
        assert.equal(result, committed ? "nothing_due" : "erased");
        assert.deepEqual((await pool.query("SELECT DISTINCT used FROM accounts")).rows, [{ used: "reached" }]);
        console.log(`Killed after ${point}: restart passed`);
      } finally {
        if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      }
    }
  } finally {
    await close();
  }
}
