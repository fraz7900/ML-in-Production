// Age the chat and its end together and seed prior cutoff values, so real rounds sample the real database clock.
import { setTimeout as delay } from "node:timers/promises";

import type { Pool } from "pg";
import { expect, it } from "vitest";

import { buildApp } from "../../app.js";
import { transact } from "../../db.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { readReport } from "../../staff/report.js";
import { reportScreen } from "../../staff/screens.js";
import { callPeople } from "../../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";
import { createEraseLoop, type EraseLogWord } from "./loop.js";
import { runEraseCommand } from "./main.js";

const evidence = "A kept sentence from the old chat";
const accepted = [204, ""];
const missing = [404, '{"error":"not_found"}'];

async function withClock<T>(run: (clock: Awaited<ReturnType<typeof startClock>>) => Promise<T>): Promise<T> {
  const clock = await startClock();
  try {
    return await run(clock);
  } finally {
    try {
      await clock.app.close();
    } finally {
      await clock.close();
    }
  }
}

async function startClock() {
  const suite = await isolatedDatabase();
  const { pool, config, redisPrefix } = suite;
  const app = buildApp({ config, pool, redisPrefix, media: idleMedia });
  const { send, person, askFriend, block } = callPeople(app, pool);
  async function chat(hours: number) {
    const l = await person();
    const d = await person();
    const { id: requestId } = await askFriend(l, d);
    const answer = await send("POST", `/v1/friend-requests/${requestId}/actions`, d, { requestId, action: "accept" });
    expect(answer.statusCode).toBe(200);
    const { friendship: { id } } = answer.json<{ friendship: { id: string } }>();
    const message = (by: typeof d, text: string) =>
      send("POST", `/v1/friendships/${id}/messages`, by, { friendshipId: id, text });
    expect((await message(l, "hello")).statusCode).toBe(201);
    expect((await message(d, "hello")).statusCode).toBe(201);
    const sent = await message(d, evidence);
    expect(sent.statusCode).toBe(201);
    const messageId = sent.json<{ id: string }>().id;
    expect((await send("DELETE", "/v1/account", d)).statusCode).toBe(200);
    const step = "$2::int * interval '1 hour'";
    const accounts = [l.accountId, d.accountId];
    await transact(pool, async (db) => {
      expect((await db.query(`UPDATE accounts SET closed_at = closed_at - ${step}
        WHERE id = $1 AND closed_at IS NOT NULL`, [d.accountId, hours])).rowCount).toBe(1);
      expect((await db.query(`UPDATE account_erasures SET asked_at = asked_at - ${step}, due_at = due_at - ${step},
        sign_in_kept_until = sign_in_kept_until - ${step} WHERE account_id = $1`, [d.accountId, hours])).rowCount).toBe(1);
      expect((await db.query(`UPDATE accounts SET created_at = created_at - ${step}
        WHERE id = ANY($1)`, [accounts, hours])).rowCount).toBe(2);
      await db.query(`UPDATE sessions SET expires_at = expires_at - ${step} WHERE account_id = ANY($1)`, [accounts, hours]);
      expect((await db.query(`UPDATE friend_requests SET created_at = created_at - ${step},
        expires_at = expires_at - ${step} WHERE id = $1`, [requestId, hours])).rowCount).toBe(1);
      expect((await db.query(`UPDATE friendships SET since = since - ${step}, warmed_up_at = warmed_up_at - ${step}
        WHERE id = $1`, [id, hours])).rowCount).toBe(1);
      expect((await db.query(`UPDATE messages SET sent_at = sent_at - ${step}
        WHERE friendship_id = $1`, [id, hours])).rowCount).toBe(3);
    });
    const report = async () => {
      const reply = await send("POST", "/v1/reports", l,
        { targetAccountId: d.accountId, messageId, category: "other", context: "chat" });
      return [reply.statusCode, reply.body];
    };
    const kept = async () => (await pool.query(`SELECT chat_erased_at IS NULL AS unmarked,
      (SELECT count(*)::int FROM messages WHERE friendship_id = $1) AS messages
      FROM friendships WHERE id = $1`, [id])).rows[0];
    expect(await kept()).toEqual({ unmarked: true, messages: 3 });
    return { id, l, d, messageId, report, kept, block: () => block(l, d) };
  }
  const line = async () => (await pool.query<{ line: string }>("SELECT line::text FROM erase_line")).rows[0]!.line;
  const oldLine = async (hours: number) => {
    await pool.query("UPDATE erase_line SET line = clock_timestamp() - $1 * interval '1 hour'", [hours]);
    return line();
  };
  const round = async (pause?: (ms: number) => Promise<void>) => {
    const warnings: EraseLogWord[] = [];
    await createEraseLoop({ pool, mode: "chats", warn: (word) => warnings.push(word), ...(pause && { pause }) }).tick();
    return warnings;
  };
  const goOn = (yes: boolean) => runEraseCommand(pool, ["go-on", ...(yes ? ["--yes"] : [])], () => undefined);
  return { ...suite, app, chat, line, oldLine, round, goOn };
}

const intact = { unmarked: true, messages: 3 };
const erased = { unmarked: false, messages: 0 };

it.skipIf(skipDbTests)("F7 case 6: a 25-hour rollback keeps refusals and erases nothing", async () => {
  await withClock(async ({ chat, line, oldLine, round }) => {
    const young = await chat(47);
    const old = await chat(49);
    const before = await oldLine(23);
    expect(await young.report()).toEqual(missing);
    expect(await round()).toContain("erase_waits_for_clock");
    expect(await line()).toBe(before);
    expect(await young.report()).toEqual(missing);
    expect(await young.kept()).toEqual(intact);
    expect(await old.kept()).toEqual(intact);
  });
});

it.skipIf(skipDbTests)("F7 case 6: a 23-hour rollback protects a 30-hour-old chat", async () => {
  await withClock(async ({ chat, line, oldLine, round }) => {
    const young = await chat(30);
    const due = await chat(49);
    const before = await oldLine(25);
    expect(await round()).toEqual([]);
    expect(await line()).toBe(before);
    expect(await young.kept()).toEqual(intact);
    expect(await due.kept()).toEqual(erased);
  });
});

it.skipIf(skipDbTests).each([23, 25])("F7 case 6: forward jump of %i hours", async (hours) => {
  await withClock(async ({ chat, line, oldLine, round, goOn }) => {
    const due = await chat(49);
    const before = await oldLine(48 + hours);
    expect(await due.report()).toEqual(accepted);
    const words = await round();
    if (hours === 25) {
      expect(words).toContain("erase_waits_for_clock");
      expect(await due.kept()).toEqual(intact);
      expect(await due.report()).toEqual(accepted);
      expect(await goOn(false)).toBe(0);
      expect(await line()).toBe(before);
      expect(await goOn(true)).toBe(0);
      await round();
    } else {
      expect(words).toEqual([]);
    }
    expect(await line()).not.toBe(before);
    expect(await due.report()).toEqual(missing);
    expect(await due.kept()).toEqual(erased);
  });
});

it.skipIf(skipDbTests)("F7 case 7: after three days idle, go-on erases only the due chats", async () => {
  await withClock(async ({ chat, line, oldLine, round, goOn }) => {
    const due = [await chat(73), await chat(71)];
    const young = await chat(47);
    const before = await oldLine(120);
    expect(await round()).toContain("erase_waits_for_clock");
    expect(await line()).toBe(before);
    for (const pair of due) {
      expect(await pair.kept()).toEqual(intact);
      expect(await pair.report()).toEqual(accepted);
    }
    expect(await goOn(true)).toBe(0);
    await round();
    for (const pair of due) {
      expect(await pair.kept()).toEqual(erased);
      expect(await pair.report()).toEqual(missing);
    }
    expect(await young.kept()).toEqual(intact);
    expect(await young.report()).toEqual(accepted);
  });
});

it.skipIf(skipDbTests)("F7 case 7: a chat that cannot be erased does not stop the next due chat", async () => {
  await withClock(async ({ chat, pool, round }) => {
    const previous = await chat(70);
    const stuck = await chat(60);
    const next = await chat(50);
    await transact(pool, async (db) => {
      await db.query("SELECT id FROM friendships WHERE id = $1 FOR UPDATE", [stuck.id]);
      expect(await round()).toContain("erase_failed");
      // Its messages can be removed without the row lock, but the job cannot finish this chat.
      expect(await stuck.kept()).toEqual({ unmarked: true, messages: 0 });
      expect(await previous.kept()).toEqual(erased);
      expect(await next.kept()).toEqual(erased);
    });
    await round();
    expect(await stuck.kept()).toEqual(erased);
  });
});

// The test owns both the trigger and the holding connection. The advisory wait exposes the actual statement boundary.
async function holdTrigger(pool: Pool, event: "AFTER UPDATE OF chat_erased_at ON friendships" |
  "BEFORE INSERT ON reports" | "BEFORE DELETE ON messages") {
  await pool.query("CREATE SEQUENCE f7_expired_budget MINVALUE 0 START 0");
  await pool.query(`CREATE FUNCTION f7_wait() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      PERFORM pg_advisory_xact_lock(81045, 7);
      IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
      RETURN NEW;
    EXCEPTION WHEN lock_not_available THEN
      PERFORM setval('f7_expired_budget', setting::bigint) FROM pg_settings WHERE name = 'lock_timeout';
      RAISE;
    END $$`);
  await pool.query(`CREATE TRIGGER f7_wait ${event} FOR EACH ROW EXECUTE FUNCTION f7_wait()`);
  const db = await pool.connect();
  await db.query("BEGIN");
  await db.query("SELECT pg_advisory_xact_lock(81045, 7)");
  const { pid } = (await db.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!;
  return {
    pid,
    async release() {
      try { await db.query("ROLLBACK"); } finally { db.release(); }
    },
  };
}

async function waiter(pool: Pool, holder: number): Promise<number | undefined> {
  const waiting = await pool.query<{ pid: number }>("SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))",
    [holder]);
  return waiting.rows[0]?.pid;
}

async function waitForOverlap(pool: Pool, holder: number, operation: Promise<unknown>) {
  let finished = false;
  void operation.then(() => { finished = true; }, () => { finished = true; });
  const deadline = performance.now() + 2_000;
  while (!finished && performance.now() < deadline) {
    const pid = await waiter(pool, holder);
    if (pid !== undefined) return pid;
    await delay(5);
  }
  return undefined;
}

async function observeOverlap(attempt: () => Promise<boolean>) {
  for (let tries = 0; tries < 3; tries++) {
    if (await attempt()) return;
  }
  throw new Error("The intended lock overlap was never observed in three fresh fixtures");
}

it.skipIf(skipDbTests).each(["before", "during", "after"])(
  "F7 case 4: a block %s the last update goes through", async (when) => {
    await observeOverlap(() => withClock(async ({ chat, pool, round }) => {
      const due = await chat(49);
      const stored = async () => (await pool.query("SELECT 1 FROM blocks WHERE blocker = $1 AND target = $2",
        [due.l.accountId, due.d.accountId])).rowCount;
      const block = async () => {
        expect((await due.block()).statusCode).toBe(204);
        expect(await stored()).toBe(1);
      };
      if (when === "before") await round(block);
      if (when === "after") {
        await round();
        expect(await due.kept()).toEqual(erased);
        await block();
      }
      if (when === "during") {
        const held = await holdTrigger(pool, "AFTER UPDATE OF chat_erased_at ON friendships");
        const job = round();
        let blockFinished: Promise<void> | undefined;
        let overlapped = false;
        try {
          const jobPid = await waitForOverlap(pool, held.pid, job);
          if (jobPid === undefined) return false;
          blockFinished = block();
          if (await waitForOverlap(pool, jobPid, blockFinished) === undefined) return false;
          overlapped = true;
          // Keep the holder open and prove what released the block instead of timing the HTTP response.
          await blockFinished;
          expect(await job).toContain("erase_failed");
          expect((await pool.query("SELECT last_value::int AS ms, is_called FROM f7_expired_budget")).rows)
            .toEqual([{ ms: 250, is_called: true }]);
        } finally {
          await held.release();
          await Promise.all([job, blockFinished]);
          if (!overlapped) {
            await round();
            expect(await due.kept()).toEqual(erased);
          }
        }
        await round();
      }
      expect(await stored()).toBe(1);
      expect(await due.kept()).toEqual(erased);
      return true;
    }));
  });

it.skipIf(skipDbTests).each(["report", "erase"])("F7 case 5: %s wins the race with complete evidence or refusal", async (first) => {
  await observeOverlap(() => withClock(async ({ chat, pool, oldLine, round }) => {
    const due = await chat(49);
    const { rows: [message] } = await pool.query<{ sent: string }>(
      "SELECT sent_at::text AS sent FROM messages WHERE id = $1", [due.messageId]);
    const storedEvidence = async () => (await pool.query<{ id: string }>(
      "SELECT id, message_id, evidence_text, evidence_sent_at::text AS sent FROM reports")).rows;
    await oldLine(50);
    const held = await holdTrigger(pool, first === "report" ? "BEFORE INSERT ON reports" : "BEFORE DELETE ON messages");
    const started = first === "report" ? due.report() : round();
    let overlapped = false;
    try {
      const jobPid = await waitForOverlap(pool, held.pid, started);
      if (jobPid !== undefined) {
        if (first === "report") {
          await round();
          expect(await due.kept()).toEqual(erased);
          overlapped = true;
        } else {
          const reply = await due.report();
          overlapped = await waiter(pool, held.pid) === jobPid;
          expect(reply).toEqual(missing);
          expect(await storedEvidence()).toEqual([]);
          expect(await due.kept()).toEqual(intact);
        }
      }
    } finally {
      await held.release();
      await started;
    }
    const outcome = await started;
    if (first === "erase" && outcome.length === 1 && outcome[0] === "erase_failed") {
      const { rows: [budget] } = await pool.query<{ ms: number; is_called: boolean }>(
        "SELECT last_value::int AS ms, is_called FROM f7_expired_budget");
      if (budget?.is_called && budget.ms === 250) {
        // The held DELETE timed out before release, including after the last observed overlap.
        expect(await due.kept()).toEqual(intact);
        return false;
      }
    }
    expect(outcome).toEqual(first === "report" ? accepted : []);
    if (first === "report") {
      const stored = await storedEvidence();
      expect(stored).toEqual([{ id: expect.any(String), message_id: due.messageId, evidence_text: evidence, sent: message!.sent }]);
      const shown = await readReport(pool, { staff: "s7" }, stored[0]!.id);
      expect(shown.answer).toBe("shown");
      if (shown.answer === "shown") expect(reportScreen(shown.view, 100).join("\n")).toContain(evidence);
    } else {
      expect(await due.kept()).toEqual(erased);
      expect(await storedEvidence()).toEqual([]);
    }
    if (!overlapped) return false;
    if (first === "report") expect(await due.kept()).toEqual(erased);
    return true;
  }));
});

it.skipIf(skipDbTests)("F7 case 4: the last update checks again for messages", async () => {
  await withClock(async ({ chat, pool, round }) => {
    const due = await chat(49);
    // Inject one row in the gap after the empty delete. HTTP correctly forbids sending into this chat.
    await pool.query("CREATE TABLE f7_recount_message AS SELECT * FROM messages WHERE id = $1", [due.messageId]);
    await pool.query(`CREATE FUNCTION f7_restore_message() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM deleted) THEN
          INSERT INTO messages SELECT * FROM f7_recount_message;
          TRUNCATE f7_recount_message;
        END IF;
        RETURN NULL;
      END $$`);
    await pool.query(`CREATE TRIGGER f7_restore AFTER DELETE ON messages REFERENCING OLD TABLE AS deleted
      FOR EACH STATEMENT EXECUTE FUNCTION f7_restore_message()`);
    let sawRecount = false;
    expect(await round(async () => {
      const rows = await due.kept();
      if (rows.messages === 1) {
        expect(rows.unmarked).toBe(true);
        sawRecount = true;
      }
    })).toEqual([]);
    expect(sawRecount).toBe(true);
    expect(await due.kept()).toEqual(erased);
  });
});
