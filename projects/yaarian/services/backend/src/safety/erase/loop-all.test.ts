// T-052 S6b1: the loop in the mode `all`: every step by itself, turns, errors, and what `off` and `chats` never do.
import type { Pool } from "pg";
import { afterEach, describe, expect, it } from "vitest";

import { skipDbTests } from "../../test-db.js";
import { eraseChatStep } from "./chat-step.js";
import { CONSENT_ERASE_BATCH_SIZE, eraseConsentStep } from "./consent-step.js";
import { dueForChatEraseSql, dueForProfileEraseSql, endableAccountSql, endableFriendshipSql } from "./ended.js";
import { createEraseLoop } from "./loop.js";
import { eraseProfileStep } from "./profile-step.js";
import { eraseRequestStep } from "./request-step.js";
import { lastStepWorld } from "./test-last-step.js";

// The statement by which each kind of work writes, in the order of a minute.
const WRITES = [["chat", "DELETE FROM messages"], ["request", "DELETE FROM friend_requests"], ["consent", "DELETE FROM consent"],
  ["call", "DELETE FROM call_participants"], ["profile", "profile_erased_at = statement_timestamp()"],
  ["bare", "DELETE FROM friendships"], ["finish", "SET erased_at ="]] as const;

describe.skipIf(skipDbTests)("the erase loop, mode all (T-052 S6b1)", { timeout: 60_000 }, () => {
  const world = lastStepWorld({ chat: eraseChatStep, consent: eraseConsentStep });
  const { sql, two, friends, remove, tapped, hashesGone } = world;
  afterEach(async () => { await sql("TRUNCATE accounts CASCADE"); });

  async function loop(mode: "off" | "chats" | "all",
    extra: { pool?: Pool; budgetMs?: number; consentEra?: number; candidateLimit?: number; now?: () => number } = {}) {
    const [{ era }] = await sql<{ era: string }>("SELECT era FROM consent_era") as [{ era: string }];
    const words: string[] = [], pauses: number[] = [];
    let clock = 0;
    const made = createEraseLoop({ pool: world.pool, mode, consentEra: Number(era), warn: (word) => words.push(word),
      now: () => clock, pause: async (ms) => { pauses.push(ms); clock += ms; }, ...extra });
    return { words, pauses, minute: async () => { await made.tick(); clock += 60_000; }, close: () => made.close() };
  }

  // One deletion, with work of every kind, and what is left of it once all is done.
  async function story() {
    const [d, l] = await two();
    await friends(d, l);
    await world.people.askFriend(d, await world.people.person());
    await remove(d);
    await sql("UPDATE friend_requests SET expires_at = expires_at - interval '700 hours'");
    await hashesGone();
    return d;
  }
  const end = (d: { accountId: string }) => sql(`SELECT erased_at IS NOT NULL AS done,
    (SELECT count(*)::int FROM friendships) AS pairs, (SELECT count(*)::int FROM calls) AS calls,
    (SELECT count(*)::int FROM messages) AS messages, (SELECT count(*)::int FROM friend_requests) AS requests
    FROM accounts WHERE id = $1`, [d.accountId]);
  const ENDED = [{ done: true, pairs: 0, calls: 0, messages: 0, requests: 0 }];

  // Rows made by SQL, for many pairs at once: each ended `hours` ago, with a message, a warm-up and a declined call.
  const seed = (tag: string, pairs: number, hours: number) => sql(`
    WITH people AS (INSERT INTO accounts (id, handle, terms_version, declared_adult)
      SELECT id, id, current_date, true FROM (SELECT $1 || 'a' AS id UNION ALL
        SELECT $1 || 'b' || g FROM generate_series(1, $2::int) g) n RETURNING id),
    made AS (INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at)
      SELECT 'f_' || id, $1 || 'a', id, now() - interval '400 hours', now(), now() - make_interval(hours => $3::int)
      FROM people WHERE id <> $1 || 'a' RETURNING id, account_a, account_b),
    said AS (INSERT INTO messages (id, friendship_id, sender, text, sent_at) SELECT 'm_' || id, id, account_a, 'x', now() FROM made)
    INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      SELECT 'c_' || id, id, account_a, account_b, 'declined', now(), now() FROM made`, [`acct_${tag}_`, pairs, hours]);
  const left = async (tag: string) => (await sql(`SELECT
    (SELECT count(*)::int FROM friendships WHERE id LIKE $1 AND chat_erased_at IS NULL) AS chats,
    (SELECT count(*)::int FROM friendships WHERE id LIKE $1 AND warmed_up_at IS NOT NULL) AS consents,
    (SELECT count(*)::int FROM calls WHERE friendship_id LIKE $1) AS calls`, [`f_acct_${tag}_%`]))[0];
  const request = (id: string, tag: string, hours: number) => sql(`INSERT INTO friend_requests
    (id, sender, recipient, intro_prompt_id, status, created_at, expires_at) VALUES
    ($1, $2 || 'a', $2 || 'b1', 'new_here', 'declined', now() - interval '900 hours', now() - make_interval(hours => $3::int))`,
  [id, `acct_${tag}_`, hours]);

  it("does every kind of work in order, each at least once however late it is; off and chats none of the new", async () => {
    const d = await story();
    const seen: string[] = [];
    const pool = tapped((text, run) => {
      const kind = WRITES.find(([, part]) => text.includes(part))?.[0];
      if (kind && seen.at(-1) !== kind) seen.push(kind);
      return run();
    });
    const wrote = async (mode: "off" | "chats" | "all", budgetMs?: number) => {
      seen.length = 0;
      await (await loop(mode, { pool, ...(budgetMs !== undefined && { budgetMs }) })).minute();
      return [...seen];
    };
    expect(await wrote("off")).toEqual([]);
    expect(await wrote("chats", 0)).toEqual([]);
    expect(await wrote("all", 0)).toEqual(WRITES.map(([kind]) => kind));
    expect(await wrote("chats")).toEqual(["chat"]);
    await wrote("all");
    expect(await sql("SELECT erased_at IS NOT NULL AS done FROM accounts WHERE id = $1", [d.accountId]))
      .toEqual([{ done: true }]);
  });

  it("finishes 200 pairs behind one that always fails and one that waits for a room", async () => {
    await seed("x", 1, 300);
    await seed("w", 1, 250);
    await seed("h", 200, 100);
    await request("locked", "h", 300);
    await request("young", "x", 60);
    await sql("INSERT INTO room_cleanup (call_id) VALUES ('c_f_acct_w_b1')");
    const holder = await world.pool.connect();
    try {
      await holder.query("BEGIN; SET LOCAL idle_in_transaction_session_timeout = 0"); // idle longer than the pool's 30 s
      await holder.query("SELECT 1 FROM friendships WHERE id = 'f_acct_x_b1' FOR UPDATE");
      await holder.query("SELECT 1 FROM calls WHERE id = 'c_f_acct_x_b1' FOR UPDATE");
      await holder.query("SELECT 1 FROM friend_requests WHERE id = 'locked' FOR UPDATE");
      const run = await loop("all");
      for (let minutes = 0; minutes < 3; minutes++) await run.minute();
      expect(await left("h")).toEqual({ chats: 0, consents: 0, calls: 0 });
      expect(await left("w")).toEqual({ chats: 0, consents: 0, calls: 1 });
      expect(await left("x")).toEqual({ chats: 1, consents: 1, calls: 1 });
      expect(await sql("SELECT id FROM friend_requests")).toEqual([{ id: "locked" }]);
      expect(run.words.filter((word) => word === "erase_failed")).toHaveLength(3);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  });

  it("pauses between two steps that did something, and not after an idle question", async () => {
    await seed("p", 2, 100);
    await sql("INSERT INTO room_cleanup (call_id) VALUES ('c_f_acct_p_b1')");
    const run = await loop("all");
    await run.minute();
    // 9 steps (2 chats of 2, 2 consents, a call that waits, a call of 2): no pause before the first or after the idle one.
    expect(run.pauses).toEqual(Array(7).fill(20));
    await run.minute();
    expect(run.pauses).toHaveLength(7);
  });

  it("keeps each kind's place from minute to minute, so a head that waits does not keep the next one out", async () => {
    await seed("k", 1, 100);
    await seed("j", 1, 90);
    await sql("INSERT INTO room_cleanup (call_id) VALUES ('c_f_acct_k_b1')");
    const run = await loop("all", { candidateLimit: 1 });
    await run.minute();
    await run.minute();
    expect(await left("j")).toEqual({ chats: 0, consents: 0, calls: 0 });
  });

  it("shares the time of a minute between the kinds", async () => {
    await seed("t", 6, 100);
    await (await loop("all", { budgetMs: 120 })).minute();
    // Six turns of 20 ms, one pause each: two rounds, in which each kind gets on. Chats alone would else take them.
    expect(await left("t")).toEqual({ chats: 5, consents: 4, calls: 4 });
  });

  it("goes on behind an item that fails and behind a list that cannot be read", async () => {
    await seed("y", 2, 100);
    await request("kept", "y", 300);
    let failed = 0;
    const tap = tapped((text, run) => {
      if (text.includes("DELETE FROM consent") && !failed++) throw new Error("x");
      return run();
    });
    // The lists are asked of the pool itself, the steps of a connection of it.
    const pool = Object.create(tap, { query: { value: async (text: string, values?: unknown[]) => {
      if (text.includes("FROM friend_requests r")) throw new Error("x");
      return world.pool.query(text, values);
    } } }) as Pool;
    const run = await loop("all", { pool });
    await expect(run.minute()).resolves.toBeUndefined();
    expect(await left("y")).toEqual({ chats: 0, consents: 1, calls: 0 });
    expect(await sql("SELECT id FROM friend_requests")).toEqual([{ id: "kept" }]);
  });

  it("says erase_failed for a request and for a call that must be tried again, each by itself", async () => {
    for (const [tag, statement] of [["u", "DELETE FROM friend_requests"], ["v", "DELETE FROM call_participants"]] as const) {
      await seed(tag, 1, 50); // not late yet, so there is no other word
      await request(`busy_${tag}`, tag, 59);
      const run = await loop("all", { pool: tapped((text, go) => {
        if (text.includes(statement)) throw Object.assign(new Error("x"), { code: "55P03" });
        return go();
      }) });
      await run.minute();
      expect(run.words, tag).toEqual(["erase_failed"]);
    }
  });

  it("gives the consent step its era: with another one nothing of consent goes, and it says so", async () => {
    await seed("e", 1, 100);
    const run = await loop("all", { consentEra: 999 });
    await run.minute();
    expect(await left("e")).toEqual({ chats: 0, consents: 1, calls: 0 });
    expect(run.words).toContain("erase_failed");
  });

  it("takes the consent step's not_due as nothing done and never as finished", async () => {
    await seed("d", 1, 50); // not late yet, so there is no word
    // The update of the step goes nowhere, so work is left when it asks again: it rolls back and answers not_due.
    await sql("CREATE FUNCTION keep_row() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NULL; END'");
    await sql("CREATE TRIGGER keep_row BEFORE UPDATE OF warmed_up_at ON friendships FOR EACH ROW EXECUTE FUNCTION keep_row()");
    const run = await loop("all");
    await run.minute();
    expect(await left("d")).toEqual({ chats: 0, consents: 1, calls: 0 });
    // Chat of 2, the consent step, a call of 2: no pause after the consent step.
    expect([run.pauses.length, run.words]).toEqual([3, []]);
    await sql("DROP FUNCTION keep_row CASCADE");
    await run.minute();
    expect(await left("d")).toEqual({ chats: 0, consents: 0, calls: 0 });
  });

  it("takes a pair's further batches of consent in the same minute", async () => {
    await seed("b", 1, 100);
    await sql(`WITH w AS (INSERT INTO consent_writers (friendship_id, account_id, writer)
        VALUES ('f_acct_b_b1', 'acct_b_a', gen_random_uuid()) RETURNING friendship_id, account_id, writer)
      INSERT INTO consent_ops (friendship_id, account_id, writer, op)
        SELECT friendship_id, account_id, writer, gen_random_uuid() FROM w, generate_series(1, $1::int)`,
    [CONSENT_ERASE_BATCH_SIZE + 1]);
    await (await loop("all")).minute();
    expect(await left("b")).toEqual({ chats: 0, consents: 0, calls: 0 });
  });

  it.each(["DELETE FROM consent", "DELETE FROM call_participants", "profile_erased_at = statement_timestamp()"])(
    "stopped in the middle, at %s, asks no further list; the next loop reaches the end", async (at) => {
      const d = await story();
      let stopped = false, asked = 0;
      let close = async (): Promise<void> => {};
      const tap = tapped((text, go) => {
        if (!stopped && text.includes(at)) { stopped = true; void close(); }
        return go();
      });
      const pool = Object.create(tap, { query: { value: (text: string, values?: unknown[]) => {
        if (stopped) asked++;
        return world.pool.query(text, values);
      } } }) as Pool;
      // A clock that moves at each look: a stop that is not seen then ends with the budget instead of spinning for ever.
      let time = 0;
      const first = await loop("all", { pool, now: () => (time += 10) });
      close = first.close;
      await first.minute();
      expect([stopped, asked]).toEqual([true, 0]);
      const next = await loop("all");
      for (let minutes = 0; minutes < 3; minutes++) await next.minute();
      expect(await end(d)).toEqual(ENDED);
    });

  it("reaches the same end with two loops at once", async () => {
    const d = await story();
    const both = [await loop("all"), await loop("all")];
    for (let minutes = 0; minutes < 3; minutes++) await Promise.all(both.map((one) => one.minute()));
    expect(await end(d)).toEqual(ENDED);
  });

  it("takes exactly the request it is given, and only a due one", async () => {
    await seed("r", 1, 100);
    await request("older", "r", 300);
    await request("younger", "r", 200);
    await request("early", "r", 1);
    expect(await eraseRequestStep(world.pool, "early")).toBe("nothing_due");
    expect(await eraseRequestStep(world.pool, "younger")).toBe("erased");
    expect(await sql("SELECT id FROM friend_requests ORDER BY id")).toEqual([{ id: "early" }, { id: "older" }]);
  });

  // One pair ended `hours` ago, of which only the named parts are left: the real steps have erased the others.
  async function pairLeft(tag: string, hours: number, ...left: string[]) {
    await seed(tag, 1, hours);
    for (const [name, step] of Object.entries(world.STEPS)) if (!left.includes(name)) await step(`f_acct_${tag}_b1`);
  }
  async function account(tag: string, how: "closed" | "asked", hours: number) {
    await sql("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $1, current_date, true)", [tag]);
    await sql(how === "closed" ? `UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(),
      closed_at = now() - make_interval(hours => $2::int) WHERE id = $1`
      : "UPDATE accounts SET status = 'suspended' WHERE id = $1 AND $2 > 0", [tag, hours]);
    if (how === "asked") await sql(`INSERT INTO account_erasures (account_id, asked_at, due_at)
      SELECT $1, now() - make_interval(hours => $2::int), now()`, [tag, hours]);
  }
  const words = async (mode: "off" | "chats" | "all", pool?: Pool) => {
    const run = await loop(mode, pool ? { pool } : {});
    await run.minute();
    return run.words;
  };

  it.each<[string, number, (tag: string, hours: number) => Promise<unknown>]>([
    ["a consent", 60, (tag, hours) => pairLeft(tag, hours, "consent")],
    ["a call", 60, (tag, hours) => pairLeft(tag, hours, "call")],
    ["a friend request", 60, async (tag, hours) => { await pairLeft(tag, 50); await request(tag, tag, hours); }],
    ["a closed account", 696, (tag, hours) => account(tag, "closed", hours)],
    ["an account asked to be deleted", 696, (tag, hours) => account(tag, "asked", hours)],
    // Nothing but the chat's own mark is open, so no other question can say the word.
    ["a chat", 60, async (tag, hours) => {
      await pairLeft(tag, hours);
      await sql("UPDATE friendships SET chat_erased_at = NULL WHERE id = $1", [`f_acct_${tag}_b1`]);
    }],
    // F-T-052-1801: an erased profile does not end the wait, and a pair ends by a deletion too.
    ["an account whose profile is erased", 696, async (tag, hours) => {
      await account(tag, "closed", hours);
      expect(await eraseProfileStep(world.pool, tag)).toBe(true);
    }],
    ["a pair ended by a deletion", 60, async (tag, hours) => {
      await seed(tag, 1, 0);
      await sql("UPDATE friendships SET removed_at = NULL WHERE id = $1", [`f_acct_${tag}_b1`]);
      await sql(`UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(),
        closed_at = now() - make_interval(hours => $2::int) WHERE id = $1`, [`acct_${tag}_b1`, hours]);
      for (const step of [world.STEPS.chat, world.STEPS.call]) await step(`f_acct_${tag}_b1`); // the consent is left
    }],
  ])("says erase_late for %s from its time on, and not before", async (kind, hours, make) => {
    for (const [side, age, said] of [["early", hours - 1, []], ["late", hours + 1, ["erase_late"]]] as const) {
      await make(`${kind.replaceAll(" ", "")}${side}`, age);
      expect(await words("all"), side).toEqual(said);
    }
  });

  // Each kind of open room work, put on a call: the call's id, and how long ago.
  const ROOM = {
    room_cleanup: "INSERT INTO room_cleanup (call_id, created_at) VALUES ($1, now() - $2::interval)",
    room_provisioning: `INSERT INTO room_provisioning (call_id, kind, nonce, state, started_at)
      VALUES ($1, 'repair', $1, 'released', now() - $2::interval)`,
    livekit_inbox: `INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity,
      participant_sid, received_at) VALUES ($1, 'participant_joined', 0, $1, 'RM_x', 'ident', 'PA_x', now() - $2::interval)`,
  };

  it.each(Object.entries(ROOM))("says erase_waits_for_room, not erase_late, once %s has held a call an hour", async (table, hold) => {
    await pairLeft(table, 100, "call");
    for (const [held, said] of [["59 minutes", []], ["61 minutes", ["erase_waits_for_room"]]] as const) {
      await sql(`DELETE FROM ${table}`);
      await sql(hold, [`c_f_acct_${table}_b1`, held]);
      expect(await words("all"), held).toEqual(said);
    }
  });

  it.each<[string, number, string, string[]]>([
    ["no room word for a pair that is not due", 10, "declined", []],
    ["the room word for a call that is still live", 100, "accepted", ["erase_late", "erase_waits_for_room"]],
  ])("says %s", async (_what, hours, state, said) => {
    await pairLeft(state, hours, "call");
    await sql("UPDATE calls SET state = $2 WHERE id = $1", [`c_f_acct_${state}_b1`, state]);
    await sql(ROOM.room_cleanup, [`c_f_acct_${state}_b1`, "61 minutes"]);
    expect(await words("all")).toEqual(said);
  });

  it("says erase_late for a pair's free call although a room holds another of its calls", async () => {
    await pairLeft("two", 100, "call");
    await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      SELECT 'c_free', friendship_id, caller, callee, state, created_at, ring_expires_at FROM calls WHERE id = $1`,
    ["c_f_acct_two_b1"]);
    await sql(ROOM.room_cleanup, ["c_f_acct_two_b1", "61 minutes"]);
    expect(await words("all")).toEqual(["erase_late", "erase_waits_for_room"]);
  });

  // F-T-052-1800: close() waits for what is running, never for the questions behind it.
  it.each([["the reading of the line", 0], ["the chats' question", 1], ["a later question", 2]])(
    "asks no further question after a stop during %s", async (_during, at) => {
      let asked = 0, closed: Promise<void> | undefined;
      const pool = Object.create(world.pool, { query: { value: (text: string, values?: unknown[]) => {
        if (/^SELECT 1 (FROM friendships f )?WHERE/.test(text) && ++asked === at) closed = run.close();
        return world.pool.query(text, values);
      } } }) as Pool;
      if (!at) await sql("UPDATE erase_line SET line = now()"); // the clock waits: the questions come without a turn
      const run = await loop("all", { pool });
      const running = run.minute();
      if (!at) closed = run.close();
      await running;
      await closed;
      await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
      expect(asked).toBe(at);
    });

  // A live call cannot be erased when the room work is gone either, so the room is never all that holds it.
  it.each(Object.entries(ROOM))("keeps erase_late for a call that is still live while %s stands (F-T-052-1820)",
    async (table, hold) => {
      await pairLeft(`live_${table}`, 65, "call"); // its own ids: `call_refs` keeps a call's id
      await sql("UPDATE calls SET state = 'accepted', accepted_at = now() - interval '65 hours'");
      for (const [moment, held, said] of [["before", null, ["erase_late"]], ["young row", "5 minutes", ["erase_late"]],
        ["old row", "61 minutes", ["erase_late", "erase_waits_for_room"]], ["row gone", null, ["erase_late"]]] as const) {
        await sql(`DELETE FROM ${table}`);
        if (held) await sql(hold, [`c_f_acct_live_${table}_b1`, held]);
        expect(await words("all"), moment).toEqual(said);
      }
      expect(await sql("SELECT state FROM calls")).toEqual([{ state: "accepted" }]);
    });

  // The room test above holds a `declined` call: here are the other states that are over, and the other one that is not.
  it.each<[string, string[]]>([["ended", []], ["expired", []], ["cancelled", []], ["ringing", ["erase_late"]]])(
    "asks the state of a call that young room work holds: %s says %j", async (state, said) => {
      await pairLeft(state, 100, "call");
      await sql("UPDATE calls SET state = $1", [state]);
      await sql(ROOM.room_cleanup, [`c_f_acct_${state}_b1`, "5 minutes"]);
      expect(await words("all")).toEqual(said);
    });

  // F-T-052-1960: the question is asked of one pair and its own calls, each call for itself.
  it("says no erase_late for a late pair whose only call is over and held, beside a free call not yet late", async () => {
    await pairLeft("onlyheld", 100, "call");
    await seed("fresh", 1, 10);
    await sql(ROOM.room_cleanup, ["c_f_acct_onlyheld_b1", "5 minutes"]);
    expect(await words("all")).toEqual([]);
  });

  it("says erase_late for a pair whose finished held call stands beside a live held one", async () => {
    await pairLeft("both", 100, "call");
    await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
      SELECT 'c_live_both', friendship_id, caller, callee, 'accepted', now(), now(), now() FROM calls`);
    for (const id of ["c_f_acct_both_b1", "c_live_both"]) await sql(ROOM.room_cleanup, [id, "5 minutes"]);
    expect(await words("all")).toEqual(["erase_late"]);
  });

  it("says erase_late for a pair whose consent step answers not_due every minute", async () => {
    await pairLeft("s", 100, "consent");
    await sql("CREATE FUNCTION keep_row() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NULL; END'");
    await sql("CREATE TRIGGER keep_row BEFORE UPDATE OF warmed_up_at ON friendships FOR EACH ROW EXECUTE FUNCTION keep_row()");
    const run = await loop("all");
    await run.minute();
    await run.minute();
    await sql("DROP FUNCTION keep_row CASCADE");
    expect(run.words).toEqual(["erase_late", "erase_late"]);
  });

  it("says them while the clock waits, in the mode all only, and one question that fails hides no other", async () => {
    await pairLeft("q", 100, "consent");
    await pairLeft("z", 100, "call");
    await sql(ROOM.room_cleanup, ["c_f_acct_z_b1", "2 hours"]);
    await sql("UPDATE erase_line SET line = now()"); // ahead: the clock waits, and no step runs
    const broken = Object.create(world.pool, { query: { value: async (text: string, values?: unknown[]) => {
      if (text.includes("FROM friend_requests")) throw new Error("x");
      return world.pool.query(text, values);
    } } }) as Pool;
    expect(await words("all")).toEqual(["erase_waits_for_clock", "erase_late", "erase_waits_for_room"]);
    expect(await words("all", broken))
      .toEqual(["erase_waits_for_clock", "erase_failed", "erase_late", "erase_waits_for_room"]);
    for (const mode of ["off", "chats"] as const) expect(await words(mode), mode).toEqual(["erase_waits_for_clock"]);
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
  });

  it("narrows to candidates without losing a pair or an account, however it ended and wherever the line stands", async () => {
    await seed("n", 9, 100);
    const f = (n: number) => `f_acct_n_b${n}`, b = (n: number) => `acct_n_b${n}`;
    await sql("UPDATE friendships SET removed_at = NULL WHERE id <> $1", [f(1)]);
    const close = (id: string, hours: number) => sql(`UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(),
      closed_at = now() - make_interval(hours => $2::int) WHERE id = $1`, [id, hours]);
    const ask = async (id: string, hours: number) => {
      await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [id]);
      await sql(`INSERT INTO account_erasures (account_id, asked_at, due_at)
        SELECT $1, now() - make_interval(hours => $2::int), now()`, [id, hours]);
    };
    // b2 closed, b3 asked while suspended, b4 both, b5 removed and closed, b6 only barred, b7 open; then the other side.
    await close(b(2), 800);
    await ask(b(3), 700);
    await ask(b(4), 75);
    await close(b(4), 200);
    await sql("UPDATE friendships SET removed_at = now() - interval '60 hours' WHERE id = $1", [f(5)]);
    await close(b(5), 55);
    await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [b(6)]);
    // The other side of a pair asks too.
    await seed("m", 1, 100);
    await sql("UPDATE friendships SET removed_at = NULL WHERE id = 'f_acct_m_b1'");
    await ask("acct_m_a", 700);
    const ids = async (table: string, where: string) =>
      (await sql<{ id: string }>(`SELECT id FROM ${table} t WHERE ${where} ORDER BY id`)).map(({ id }) => id);
    const same = async (hours: number) => {
      await sql("UPDATE erase_line SET line = now() - make_interval(hours => $1::int)", [hours]);
      const pairs = await ids("friendships", dueForChatEraseSql("t"));
      expect(await ids("friendships", `${endableFriendshipSql("t")} AND ${dueForChatEraseSql("t")}`)).toEqual(pairs);
      const accounts = await ids("accounts", dueForProfileEraseSql("t"));
      expect(await ids("accounts", `${endableAccountSql("t")} AND ${dueForProfileEraseSql("t")}`)).toEqual(accounts);
      return [pairs.length, accounts.length];
    };
    expect(await same(48)).toEqual([6, 3]);
    expect(await same(73)).toEqual([5, 3]);
    expect(await same(250)).toEqual([3, 0]);
    // The hub closes: every pair of it has ended for good.
    await close("acct_n_a", 700);
    expect(await same(48)).toEqual([10, 4]);
  });
});
