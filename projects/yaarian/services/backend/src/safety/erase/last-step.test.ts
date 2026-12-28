// T-052 S6a1: the bare row of a friendship goes when the profile of one of the two is erased and nothing hangs on it.
import type { Pool } from "pg";
import { describe, expect, it } from "vitest";

import { lockMembership, transact } from "../../db.js";
import { readReport } from "../../staff/report.js";
import type { Person } from "../../test-call-ends.js";
import { skipDbTests } from "../../test-db.js";
import { eraseChatStep } from "./chat-step.js";
import { eraseConsentStep } from "./consent-step.js";
import { bareEraseWorkSql, eraseBarePairStep } from "./last-step.js";
import { lastStepWorld } from "./test-last-step.js";

describe.skipIf(skipDbTests)("the bare friendship row (T-052 S6a1)", { timeout: 60_000 }, () => {
  const world = lastStepWorld({ chat: eraseChatStep, consent: eraseConsentStep });
  const { sql, two, friends, remove, profile, erased, STEPS, pairSteps, tapped, justBefore, stopped, appOn } = world;
  const bare = (id: string) => eraseBarePairStep(world.pool, id);
  const rowThere = async (id: string) => (await sql("SELECT 1 FROM friendships WHERE id = $1", [id])).length === 1;
  // A pair for which only the bare row is left to delete.
  async function ready() {
    const [d, l] = await two();
    const id = await friends(d, l);
    await erased(d);
    await pairSteps(id);
    return { d, l, id };
  }

  it("never takes the row of two people whose profiles are both there", async () => {
    const [d, l] = await two();
    const id = await friends(d, l);
    expect((await world.people.block(l, d)).statusCode).toBe(204);
    await sql("UPDATE friendships SET removed_at = removed_at - interval '49 hours' WHERE id = $1", [id]);
    await pairSteps(id);
    expect(await bare(id)).toBe("waits");
    await remove(d); // closed, asked and due, the profile step not yet run
    expect(await bare(id)).toBe("waits");
    await profile(d);
    expect(await bare(id)).toBe("deleted");
  });

  // F-T-052-1560, 1802: the step takes the one row it is asked for, however many are ready. The ids are fixed, so that
  // the person of both rows stands on a known side of them.
  it.each([["first", "side_a", "side_b", "side_c"], ["second", "side_z", "side_x", "side_y"]])(
    "takes only the row it is asked for, when another is ready too with the same %s person", async (_side, d, l, m) => {
      await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
        SELECT id, id, current_date, true FROM unnest($1::text[]) id`, [[d, l, m]]);
      const [asked, next] = [`${d}_${l}`, `${d}_${m}`];
      for (const [id, other] of [[asked, l], [next, m]]) await sql(`INSERT INTO friendships
        (id, account_a, account_b, since, removed_at) VALUES ($1, LEAST($2::text, $3::text), GREATEST($2::text, $3::text),
        now() - interval '400 hours', now() - interval '100 hours')`, [id, d, other]);
      await sql(`UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(),
        closed_at = now() - interval '700 hours' WHERE id = $1`, [d]);
      await profile({ accountId: d } as Person);
      for (const id of [asked, next]) await pairSteps(id);
      expect(await bare(asked)).toBe("deleted");
      expect(await rowThere(next)).toBe(true);
      expect(await bare(next)).toBe("deleted");
    });

  it.each([["chat", false], ["consent", true], ["call", true]] as const)(
    "waits while the %s step is not done", async (skipped, talked) => {
      const [d, l] = await two();
      let id: string;
      if (talked) id = await friends(d, l);
      else {
        const request = await world.people.askFriend(d, l);
        const answer = { requestId: request.id, action: "accept" };
        await world.people.send("POST", `/v1/friend-requests/${request.id}/actions`, l, answer);
        [{ id }] = await sql<{ id: string }>("SELECT id FROM friendships WHERE $1 IN (account_a, account_b)",
          [d.accountId]) as [{ id: string }];
      }
      await erased(d);
      for (const [name, step] of Object.entries(STEPS)) if (name !== skipped) await step(id);
      expect(await bare(id)).toBe("waits");
      expect(await rowThere(id)).toBe(true);
      await STEPS[skipped](id);
      expect(await bare(id)).toBe("deleted");
    });

  it.each([
    ["a message", `INSERT INTO messages SELECT 'msg_late', id, account_a, 'x', now() FROM friendships WHERE id = $1`,
      "DELETE FROM messages WHERE friendship_id = $1"],
    ["a warm-up time", "UPDATE friendships SET warmed_up_at = now() WHERE id = $1",
      "UPDATE friendships SET warmed_up_at = NULL WHERE id = $1"],
  ])("waits for %s that arrives just before the row would go", async (_what, arrive, leave) => {
    const { id } = await ready();
    const late = justBefore(/DELETE FROM friendships/, () => sql(arrive, [id]));
    expect(await eraseBarePairStep(late, id)).toBe("waits");
    await sql(leave, [id]);
    expect(await bare(id)).toBe("deleted");
  });

  it("answers the staff question of another report as before, until the row is gone", async () => {
    const [d, l] = await two(), [n] = await two();
    const id = await friends(d, l);
    const body = { targetAccountId: d.accountId, context: "profile", category: "other" };
    expect((await world.people.send("POST", "/v1/reports", n, body)).statusCode).toBe(204);
    const [report] = await sql<{ id: string }>("SELECT id FROM reports WHERE reporter = $1", [n.accountId]);
    const asked = () => readReport(world.pool, { staff: "s1", account: l.accountId }, report!.id);
    await erased(d);
    await pairSteps(id);
    expect(await asked()).toEqual({ answer: "you_know_them" });
    expect(await bare(id)).toBe("deleted");
    expect(await asked()).toEqual({ answer: "cannot_tell" });
  });

  it("names the pair as work from the erased profile on, also while earlier steps are still to do", async () => {
    const [d, l] = await two();
    const id = await friends(d, l);
    const work = async () => (await sql(`SELECT 1 FROM friendships f WHERE id = $1 AND ${bareEraseWorkSql("f")}`, [id])).length;
    await remove(d);
    expect(await work()).toBe(0);
    await profile(d);
    expect(await work()).toBe(1);
  });

  function later<T>() {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
  }
  // Holds the first statement that matches `at` until `go`; `held` gives the holding connection's pid.
  function gate(at: RegExp) {
    const [open, held] = [later<void>(), later<number>()];
    let used = false;
    const pool = tapped(async (text, run, db) => {
      const result = await run();
      if (used || !at.test(text)) return result;
      used = true;
      held.resolve((await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
      await open.promise;
      return result;
    });
    return { pool, held: held.promise, go: () => open.resolve() };
  }
  const waitsFor = (pid: number) => expect.poll(async () => (await sql(
    "SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).length, { interval: 5 }).toBe(1);

  // What L can do to the pair meanwhile. Each gives 204, or for the unfriending the number of rows it ended.
  async function act(kind: string, pool: Pool, l: Person, d: Person, id: string): Promise<number | null> {
    // T-027 has a contract for unfriending and no route: this is the block's statement under the block's keys.
    if (kind === "unfriending") {
      return transact(pool, async (db) => {
        await lockMembership(db, l.accountId, d.accountId);
        return (await db.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1 AND removed_at IS NULL",
          [id])).rowCount;
      });
    }
    const on = appOn(pool);
    try {
      const [url, payload] = kind === "block" ? ["/v1/blocks", { accountId: d.accountId }]
        : ["/v1/reports", { targetAccountId: d.accountId, context: "profile", category: "other" }];
      return (await on.inject({ method: "POST", url, payload, headers: { authorization: `Bearer ${l.sessionToken}` } }))
        .statusCode;
    } finally {
      await on.close();
    }
  }

  it.each(["block", "report", "unfriending"].flatMap((kind) => [[kind, "action"], [kind, "step"]] as const))(
    "a %s of the other person and the step, the %s holding first", async (kind, first) => {
      const { d, l, id } = await ready();
      const holder = gate(first === "step" ? /DELETE FROM friendships/ : /pg_advisory_xact_lock(_shared)?\(\$1, \$2\)/);
      const running = first === "step" ? eraseBarePairStep(holder.pool, id) : act(kind, holder.pool, l, d, id);
      const pid = await holder.held;
      const waiting = first === "step" ? act(kind, world.pool, l, d, id) : bare(id);
      await waitsFor(pid);
      holder.go();
      const [step, done] = first === "step" ? await Promise.all([running, waiting]) : await Promise.all([waiting, running]);
      expect(step).toBe("deleted");
      // An unfriending that comes after the row is gone finds nothing to end.
      expect(done).toBe(kind !== "unfriending" ? 204 : Number(first === "action"));
      expect(await rowThere(id)).toBe(false);
    });

  it("twice at once: once deleted, once nothing there", async () => {
    const { id } = await ready();
    expect((await Promise.all([bare(id), bare(id)])).sort()).toEqual(["deleted", "nothing_left"]);
  });

  it("ends right after a stop behind every statement", async () => {
    const { id } = await ready();
    const { stops, result } = await stopped((pool) => eraseBarePairStep(pool, id));
    // The last stop is behind the COMMIT: the run after it finds the work done.
    expect(result).toBe("nothing_left");
    expect(stops).toBeGreaterThan(3);
    expect(await rowThere(id)).toBe(false);
  });
});
