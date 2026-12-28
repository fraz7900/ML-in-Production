import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";
import type { Pool, PoolClient, QueryConfig } from "../../projects/yaarian/node_modules/@types/pg/index.d.ts";
import { buildApp } from "../../projects/yaarian/services/backend/src/app.ts";
import { transact } from "../../projects/yaarian/services/backend/src/db.ts";
import { Delivery, type Deliver } from "../../projects/yaarian/services/backend/src/delivery.ts";
import { expireRequests } from "../../projects/yaarian/services/backend/src/friends.ts";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.ts";
import { eraseRequestStep } from "../../projects/yaarian/services/backend/src/safety/erase/request-step.ts";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.ts";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.ts";

process.env.DATABASE_URL = "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian";
process.env.NODE_ENV = "test";
process.env.YAARIAN_TEST_DATABASE = "yaarian_t052s3a_test";
const suite = await isolatedDatabase();
const { pool } = suite;
const appOptions = { ...suite, media: idleMedia, maintenance: false };
const app = buildApp(appOptions);
const base = callPeople(app, pool);
const silent: Deliver = Object.assign(() => undefined, { required: () => undefined });

function gate(match: string, autocommit = false) {
  const reached = Promise.withResolvers<number>();
  const resume = Promise.withResolvers<void>();
  async function checkout() {
    const db = await pool.connect();
    return Object.assign(Object.create(db), {
      release: db.release.bind(db),
      query(request: string | QueryConfig, values?: unknown[], callback?: (error: unknown, result?: unknown) => void) {
        const run = async () => {
          const text = typeof request === "string" ? request : request.text;
          if (!text.includes(match)) {
            return typeof request === "string" ? db.query(request, values) : db.query(request);
          }
          if (autocommit) await db.query("BEGIN");
          try {
            const result = typeof request === "string" ? await db.query(request, values) : await db.query(request);
            const { rows: [{ pid }] } = await db.query("SELECT pg_backend_pid() AS pid");
            reached.resolve(pid);
            await resume.promise;
            if (autocommit) await db.query("COMMIT");
            return result;
          } catch (error) {
            if (autocommit) await db.query("ROLLBACK");
            throw error;
          }
        };
        const result = run();
        if (!callback) return result;
        void result.then((reply) => callback(null, reply), (error) => callback(error));
      },
    });
  }
  const wrapped: Pool = Object.assign(Object.create(pool), {
    connect(callback?: (error: Error | null, client?: PoolClient, release?: PoolClient["release"]) => void) {
      const pending = checkout();
      if (!callback) return pending;
      void pending.then((client) => callback(null, client, client.release), (error) => callback(error));
    },
  });
  return { wrapped, reached: reached.promise, release: resume.resolve };
}

async function waitsFor(pid: number) {
  for (let n = 0; n < 40; n++) {
    if ((await pool.query("SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rowCount) return;
    await pause(10);
  }
  throw new Error("Expected real database lock wait");
}

try {
  await pool.query("UPDATE erase_line SET line = now() - interval '48 hours'");
  const cases = [
    ["sweep", "WITH due AS", false, false],
    ["block", "UPDATE friend_requests r SET status = CASE", false, true],
    ["closing", "UPDATE friend_requests r SET status = CASE", false, true],
    ["profile save", "UPDATE accounts SET interests", true, true],
    ["replacement", "UPDATE friend_requests r SET status = CASE", false, true],
    ["acceptance", "UPDATE friend_requests r SET status = $2", false, false],
  ] as const;
  for (const [kind, match, autocommit, waits] of cases) {
    for (const stepFirst of [false, true]) {
      const sender = await base.person();
      const recipient = await base.person();
      const old = await base.askFriend(sender, recipient);
      await pool.query("UPDATE friend_requests SET expires_at = now() - interval '49 hours' WHERE id = $1", [old.id]);
      const accept = kind === "acceptance" ? await base.person() : recipient;
      const young = kind === "acceptance" ? await base.askFriend(sender, accept) : undefined;
      const installId = randomUUID();
      const body = { installId, handle: `replace_${randomUUID().slice(0, 8).replace(/[0-9]/g, "a")}`,
        clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true };
      let confirm: string | string[] | number | undefined;
      if (kind === "replacement") {
        await pool.query("UPDATE accounts SET install_hash = $2 WHERE id = $1",
          [sender.accountId, createHash("sha256").update(installId).digest("hex")]);
        confirm = (await base.send("POST", "/v1/accounts", undefined, body)).headers["existing-account"];
        assert.equal(typeof confirm, "string");
      }
      const hold = gate(stepFirst ? "DELETE FROM friend_requests r" : match, !stepFirst && autocommit);
      const otherPool = stepFirst ? pool : hold.wrapped;
      const otherApp = buildApp({ ...appOptions, pool: otherPool });
      const people = callPeople(otherApp, pool);
      const other = async () => {
        if (kind === "sweep") {
          await transact(otherPool, (db) => expireRequests(db, silent, new Delivery(undefined)));
          return;
        }
        const reply = await (kind === "block" ? people.block(sender, recipient) :
          kind === "closing" ? people.send("DELETE", "/v1/account", sender) :
          kind === "profile save" ? people.send("PUT", "/v1/me/profile", sender, { interests: ["music"], languages: ["en"] }) :
          kind === "replacement" ? otherApp.inject({ method: "POST", url: "/v1/accounts", payload: body,
            headers: { "close-account": String(confirm) } }) :
          people.send("POST", `/v1/friend-requests/${young!.id}/actions`, accept, { requestId: young!.id, action: "accept" }));
        assert.ok(reply.statusCode < 300, `${kind} returned ${reply.statusCode} ${reply.body}`);
      };
      const running = stepFirst ? eraseRequestStep(hold.wrapped) : other();
      try {
        const pid = await Promise.race([hold.reached, running.then(() => { throw new Error(`${kind} missed barrier`); }),
          pause(4000).then(() => { throw new Error(`${kind} timed out before the barrier`); })]);
        if (stepFirst) {
          const concurrent = other();
          try {
            if (waits) await Promise.race([waitsFor(pid), concurrent.then(() => { throw new Error("Completed before the wait"); })]);
            else await concurrent;
          } finally { hold.release(); }
          await concurrent;
          assert.equal(await running, "erased");
        } else {
          assert.equal(await eraseRequestStep(pool), kind === "acceptance" ? "erased" : "try_again");
          hold.release();
          await running;
          assert.equal(await eraseRequestStep(pool), kind === "acceptance" ? "nothing_due" : "erased");
        }
        assert.equal((await pool.query("SELECT 1 FROM friend_requests WHERE id = $1", [old.id])).rowCount, 0);
        assert.equal((await pool.query("SELECT used FROM accounts WHERE id = $1", [sender.accountId])).rows[0].used, "reached");
        console.log(`${kind}, ${stepFirst ? "erasure first" : "other first"}: pass`);
      } finally {
        hold.release();
        await running.catch(() => undefined);
        await otherApp.close();
      }
    }
  }
  const sender = await base.person();
  const first = await base.askFriend(sender, await base.person());
  const second = await base.askFriend(sender, await base.person());
  await pool.query(`UPDATE friend_requests SET status = 'accepted',
    expires_at = now() - CASE WHEN id = $1 THEN interval '50 hours' ELSE interval '49 hours' END
    WHERE id IN ($1, $2)`, [first.id, second.id]);
  const hold = gate("FOR NO KEY UPDATE NOWAIT");
  const running = eraseRequestStep(hold.wrapped);
  try {
    await Promise.race([hold.reached, running.then(() => { throw new Error("Never locked the first request's accounts"); })]);
    assert.deepEqual((await pool.query(`SELECT DISTINCT used FROM accounts
      WHERE id IN ($1,$2,$3)`, [sender.accountId, first.to, second.to])).rows, [{ used: "no" }]);
    // Make the other due request first, after the first step has taken its account locks and before either mark rises.
    await pool.query("UPDATE friend_requests SET expires_at = now() - interval '51 hours' WHERE id = $1", [second.id]);
    assert.equal(await eraseRequestStep(pool), "try_again");
  } finally { hold.release(); }
  assert.equal(await running, "erased");
  assert.equal((await pool.query("SELECT id FROM friend_requests WHERE id IN ($1,$2)", [first.id, second.id])).rows[0].id, second.id);
  assert.equal(await eraseRequestStep(pool), "erased");
  assert.deepEqual((await pool.query(`SELECT DISTINCT used FROM accounts
    WHERE id IN ($1,$2,$3)`, [sender.accountId, first.to, second.to])).rows, [{ used: "reached" }]);
  console.log("two steps, two due requests sharing an unmarked sender: pass");
} finally {
  await app.close();
  await suite.close();
}
