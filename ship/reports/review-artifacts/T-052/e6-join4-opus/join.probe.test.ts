// Question 3: one whole history over the real routes, then every step, with the last step asked after each of them.
// Question 2: the bare step against the states that S4's repair is about.
import type { Pool, PoolClient } from "pg";
import { describe, expect, it } from "vitest";

import { eraseCallStep } from "@src/safety/erase/call-step.js";
import { eraseChatStep } from "@src/safety/erase/chat-step.js";
import { consentEraseWorkSql, eraseConsentStep } from "@src/safety/erase/consent-step.js";
import { eraseBarePairStep, finishAccountStep } from "@src/safety/erase/last-step.js";
import { eraseProfileStep } from "@src/safety/erase/profile-step.js";
import { lastStepWorld } from "@src/safety/erase/test-last-step.js";
import type { Person } from "@src/test-call-ends.js";

describe("the joins", () => {
  const world = lastStepWorld({ chat: eraseChatStep, consent: eraseConsentStep });
  const { sql, two, friends, age, remove, requestsGone, hashesGone } = world;
  const era = async () => Number((await sql<{ era: string }>("SELECT era FROM consent_era"))[0]!.era);
  const stamp = async (who: Person) =>
    (await sql<{ erased_at: Date | null }>("SELECT erased_at FROM accounts WHERE id = $1", [who.accountId]))[0]!.erased_at;
  const bare = (id: string) => eraseBarePairStep(world.pool, id);
  const consentWork = async (id: string) =>
    (await sql<{ work: boolean }>(`SELECT ${consentEraseWorkSql("f")} AS work FROM friendships f WHERE f.id = $1`, [id]))[0]?.work;

  async function history() {
    const [d, l] = await two(), [n] = await two();
    const id = await friends(d, l); // request, accept, messages, both consents, a declined ring
    const call = (await world.people.send("POST", "/v1/calls", l, { friendshipId: id })).json<{ id: string }>().id;
    expect((await world.people.action(d, call, "accept")).statusCode).toBe(200);
    expect((await world.people.action(d, call, "end")).statusCode).toBe(200);
    const open = await world.people.askFriend(d, n); // a request that stays open
    const report = await world.people.send("POST", "/v1/reports", l,
      { targetAccountId: d.accountId, callId: call, context: "call", category: "other" });
    expect(report.statusCode).toBe(204);
    return { d, l, n, id, call, open };
  }

  it.each(["pair first", "profile first"])("erases a whole history, %s, and never stamps early", async (order) => {
    const { d, l, id, call } = await history();
    const seen: string[] = [];
    // Asks the last step after each act; until the very end it must not stamp.
    const ask = async (after: string) => {
      const answer = await finishAccountStep(world.pool, d.accountId);
      seen.push(`${after}: ${answer}`);
      expect(await stamp(d), after).toBeNull();
      expect(["waits", "not_due"], after).toContain(answer);
    };
    await ask("before the deletion");
    expect((await world.people.send("DELETE", "/v1/account", d)).statusCode).toBe(200);
    await ask("deletion");
    await age(d);
    await ask("30 days");
    const profile = async () => { expect(await eraseProfileStep(world.pool, d.accountId)).toBe(true); await ask("profile"); };
    if (order === "profile first") await profile();
    while ((await eraseChatStep(world.pool, id)).status === "deleted_batch") await ask("chat batch");
    await ask("chat");
    for (;;) {
      const { status } = await eraseConsentStep(world.pool, id, await era());
      await ask(`consent ${status}`);
      if (status !== "deleted_batch") break;
    }
    const first = await eraseCallStep(world.pool, id);
    await ask(`call ${first.status} ${first.deleted}`);
    // The accepted call's room was still on the list to close: the server's cleaning ends it, here by hand.
    const rooms = await sql("DELETE FROM room_cleanup WHERE call_id = $1 RETURNING call_id", [call]);
    const provisioning = await sql("DELETE FROM room_provisioning WHERE call_id = $1 RETURNING call_id", [call]);
    seen.push(`room rows taken: ${rooms.length} cleanup, ${provisioning.length} provisioning`);
    const second = await eraseCallStep(world.pool, id);
    await ask(`call ${second.status} ${second.deleted}`);
    const early = await bare(id);
    await ask(`bare ${early}`);
    if (order === "pair first") {
      expect(early).toBe("waits");
      await profile();
      expect(await bare(id)).toBe("deleted");
      await ask("bare deleted");
    } else expect(early).toBe("deleted");
    await requestsGone(d);
    await ask("requests");
    await hashesGone();
    expect(await finishAccountStep(world.pool, d.accountId)).toBe("erased");
    expect(await stamp(d)).not.toBeNull();
    expect(await stamp(l)).toBeNull();
    expect(await finishAccountStep(world.pool, l.accountId)).toBe("not_due");
    console.info(`${order}\n  ${seen.join("\n  ")}`);
  });

  // A pool whose clock goes back two hours after the first statement that holds `marker` (as in the test of S4's repair).
  const retreating = (marker: string): Pool => ({ connect: async () => {
    const client = await world.pool.connect();
    let moved = false;
    return Object.assign(Object.create(null) as PoolClient, {
      release: client.release.bind(client),
      query: async (text: string, values?: unknown[]) => {
        const result = await client.query(text, values);
        if (text === "BEGIN") await client.query("SELECT set_config('search_path', quote_ident(current_schema()) || ',pg_catalog', true)");
        if (!moved && text.includes(marker)) { moved = true; await client.query("SET LOCAL test.clock_delta = '-2 hours'"); }
        return result;
      },
    });
  } } as unknown as Pool);

  it("the clock goes back in the consent step: both sides wait, and both go on afterwards", async () => {
    await sql(`CREATE FUNCTION statement_timestamp() RETURNS timestamptz LANGUAGE sql STABLE AS
      $$ SELECT pg_catalog.statement_timestamp() + COALESCE(NULLIF(current_setting('test.clock_delta', true), ''), '0')::interval $$`);
    try {
      for (const marker of ["DELETE FROM consent_owners", "DELETE FROM consents", "DELETE FROM pair_notice"]) {
        const [d, l] = await two(), id = await friends(d, l);
        await remove(d);
        expect(await eraseProfileStep(world.pool, d.accountId)).toBe(true);
        await world.STEPS.chat(id);
        await world.STEPS.call(id);
        // The end stands an hour past the 48 hours, so two hours back is not due. The profile stays erased.
        await sql(`UPDATE account_erasures SET asked_at = now() - interval '49 hours' WHERE account_id = $1`, [d.accountId]);
        await sql("UPDATE accounts SET closed_at = now() - interval '49 hours' WHERE id = $1 AND closed_at IS NOT NULL", [d.accountId]);
        while ((await eraseConsentStep(world.pool, "fshp_none", await era())).status === "deleted_batch");
        const batches = async (pool: Pool) => {
          for (;;) { const { status } = await eraseConsentStep(pool, id, await era()); if (status !== "deleted_batch") return status; }
        };
        expect(await batches(retreating(marker)), marker).toBe("not_due");
        expect(await consentWork(id), marker).toBe(true);
        expect(await bare(id), marker).toBe("waits");
        expect(await finishAccountStep(world.pool, d.accountId), marker).toBe("waits");
        expect(await batches(world.pool), marker).toBe("erased");
        expect(await consentWork(id), marker).toBe(false);
        expect(await bare(id), marker).toBe("deleted");
      }
    } finally {
      const [{ name }] = await sql<{ name: string }>("SELECT quote_ident(current_schema()) AS name") as [{ name: string }];
      await sql(`DROP FUNCTION ${name}.statement_timestamp()`);
    }
  });

  it("a line that stands ahead, or behind: the bare row goes exactly when the consent step has nothing left", async () => {
    try {
      for (const [offset, expected] of [["24 hours", "erased"], ["-2000 hours", "not_due"]] as const) {
        const [d, l] = await two(), id = await friends(d, l);
        await remove(d);
        expect(await eraseProfileStep(world.pool, d.accountId)).toBe(true);
        await world.STEPS.chat(id);
        await world.STEPS.call(id);
        await sql("UPDATE erase_line SET line = now() + $1::interval", [offset]);
        let status: string;
        do { ({ status } = await eraseConsentStep(world.pool, id, await era())); } while (status === "deleted_batch");
        expect(status).toBe(expected);
        expect(await consentWork(id)).toBe(expected === "not_due");
        expect(await bare(id)).toBe(expected === "not_due" ? "waits" : "deleted");
        await sql("UPDATE erase_line SET line = now() - interval '48 hours'");
        await world.STEPS.consent(id);
        expect(await bare(id)).toBe(expected === "not_due" ? "deleted" : "nothing_left");
      }
    } finally {
      await sql("UPDATE erase_line SET line = now() - interval '48 hours'");
    }
  });

  it("each single thing the consent step counts holds the bare row, and no other column or table is missed", async () => {
    const [d, l] = await two(), id = await friends(d, l);
    await remove(d);
    expect(await eraseProfileStep(world.pool, d.accountId)).toBe(true);
    await world.pairSteps(id);
    const states = [
      ["consent_generation_a = 1", "consent_generation_a = 0"], ["consent_generation_b = 1", "consent_generation_b = 0"],
      ["consent_write_stamp_a = 1", "consent_write_stamp_a = 0"], ["consent_write_stamp_b = 1", "consent_write_stamp_b = 0"],
      ["warmed_up_at = now()", "warmed_up_at = NULL"],
    ] as const;
    for (const [put, take] of states) {
      await sql(`UPDATE friendships SET ${put} WHERE id = $1`, [id]);
      expect(await consentWork(id), put).toBe(true);
      expect(await bare(id), put).toBe("waits");
      await sql(`UPDATE friendships SET ${take} WHERE id = $1`, [id]);
    }
    for (const table of ["consents", "consent_owners"]) {
      await sql(`INSERT INTO ${table} (friendship_id, account_id) VALUES ($1, $2)`, [id, l.accountId]);
      expect(await consentWork(id), table).toBe(true);
      expect(await bare(id), table).toBe("waits");
      await sql(`DELETE FROM ${table} WHERE friendship_id = $1`, [id]);
    }
    expect(await consentWork(id)).toBe(false);
    expect(await bare(id)).toBe("deleted");
  });
});
