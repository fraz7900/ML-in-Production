// T-052 S6b2a: `erase check` and `erase dry-run`: what they count, when check fails, and that they only read.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import type { Pool } from "pg";
import { afterEach, describe, expect, it, vi } from "vitest";

import { skipDbTests } from "../../test-db.js";
import { eraseChatStep } from "./chat-step.js";
import { consentEraseList, consentEraseWorkSql, eraseConsentStep } from "./consent-step.js";
import { createEraseLoop } from "./loop.js";
import { runEraseCommand } from "./main.js";
import { eraseProfileStep } from "./profile-step.js";
import type { ReportOptions } from "./report.js";
import { lastStepWorld } from "./test-last-step.js";

const MODES = ["off", "chats", "all"] as const;
const times = /\d{4}-\d\d-\d\dT[\d:.]+Z/g;

describe.skipIf(skipDbTests)("erase check and dry-run (T-052 S6b2a)", { timeout: 60_000 }, () => {
  const world = lastStepWorld({ chat: eraseChatStep, consent: eraseConsentStep });
  const { sql, two, friends, remove, tapped, hashesGone } = world;
  const resetLine = () => sql(`INSERT INTO erase_line (id, line) VALUES (1, clock_timestamp() - interval '48 hours')
    ON CONFLICT (id) DO UPDATE SET line = excluded.line`);
  afterEach(async () => { await sql("TRUNCATE accounts CASCADE"); await resetLine(); });

  async function erase(command: "check" | "dry-run", options: ReportOptions = {}, pool: Pool = world.pool) {
    const lines: string[] = [];
    const code = await runEraseCommand(pool, [command], (line) => lines.push(line), options);
    return { code, lines };
  }
  // One minute of the loop in the mode all, on a clock that only its pauses move.
  async function minute(): Promise<string[]> {
    const [{ era }] = await sql<{ era: string }>("SELECT era FROM consent_era") as [{ era: string }];
    const words: string[] = [];
    let clock = 0;
    const made = createEraseLoop({ pool: world.pool, mode: "all", consentEra: Number(era),
      warn: (word) => words.push(word), now: () => clock, pause: async (ms) => { clock += ms; } });
    await made.tick();
    await made.close();
    return words;
  }

  // Rows made by SQL: pairs ended `hours` ago, each with a message, a warm-up and a declined call.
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
  /** A seeded pair with only `keep` left to do. */
  async function pairLeft(tag: string, hours: number, keep?: "chat" | "consent" | "call") {
    await seed(tag, 1, hours);
    for (const [name, step] of Object.entries(world.STEPS)) if (name !== keep) await step(`f_acct_${tag}_b1`);
  }
  const request = (id: string, tag: string, hours: number) => sql(`INSERT INTO friend_requests
    (id, sender, recipient, intro_prompt_id, status, created_at, expires_at) VALUES
    ($1, $2 || 'a', $2 || 'b1', 'new_here', 'declined', now() - interval '900 hours', now() - make_interval(hours => $3::int))`,
  [id, `acct_${tag}_`, hours]);
  async function closed(id: string, at: Date) {
    await sql("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $1, current_date, true)", [id]);
    await sql("UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(), closed_at = $2 WHERE id = $1", [id, at]);
  }
  const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000);
  const hold = (callId: string, age: string) =>
    sql("INSERT INTO room_cleanup (call_id, created_at) VALUES ($1, now() - $2::interval)", [callId, age]);

  it("says for a server with nothing to do exactly these lines", async () => {
    const check = await erase("check");
    expect(check.code).toBe(0);
    expect(check.lines.map((line) => line.replace(times, "T"))).toEqual([
      "clock=T line=T would_move_hours=0.0 due=0 late=0 old_hashes=0 waiting_for_clock=false oldest_hours=none",
      "erasing=off",
      "kind=requests due=0 late=0 oldest_hours=none",
      "kind=consents due=0 late=0 oldest_hours=none",
      "kind=calls due=0 late=0 waiting_for_room=0 oldest_hours=none",
      "kind=profiles due=0 oldest_hours=none",
      "kind=friendships due=0",
      "kind=accounts due=0 late=0 oldest_hours=none",
      "result=ok",
    ]);
    const dry = await erase("dry-run", { erasing: "chats" });
    expect(dry.code).toBe(0);
    expect(dry.lines.map((line) => line.replace(times, "T"))).toEqual([
      "due_chats=0 due_messages=0",
      "line=T counted_to=T waiting_for_clock=false",
      "erasing=chats",
      "kind=requests rows=0",
      "kind=consents pairs=0 rows=0",
      "kind=calls calls=0 participants=0 held=0 waiting_for_room=0",
      "kind=profiles accounts=0",
      "kind=friendships rows=0 after_the_others=0",
      "kind=finished accounts=0 after_the_others=0",
    ]);
  });

  // What stands, so that before less after is what the loop erased.
  const standing = async () => (await sql<Record<string, number>>(`SELECT
    (SELECT count(*)::int FROM friendships WHERE chat_erased_at IS NULL) AS due_chats,
    (SELECT count(*)::int FROM messages) AS due_messages,
    (SELECT count(*)::int FROM friend_requests) AS requests,
    (SELECT count(*)::int FROM friendships f WHERE ${consentEraseWorkSql("f")}) AS "consentPairs",
    (${consentEraseList.tables.map((table) => `(SELECT count(*)::int FROM ${table})`).join(" + ")}) AS "consentRows",
    (SELECT count(*)::int FROM calls) AS calls,
    (SELECT count(*)::int FROM call_participants) AS participants,
    (SELECT -count(*)::int FROM accounts WHERE profile_erased_at IS NOT NULL) AS profiles,
    (SELECT count(*)::int FROM friendships) AS pairs,
    (SELECT -count(*)::int FROM accounts WHERE erased_at IS NOT NULL) AS finished`))[0]!;
  const numbers = (lines: string[]) => Object.fromEntries(lines.flatMap((line) => {
    const kind = /^kind=(\w+)/.exec(line)?.[1];
    return [...line.matchAll(/(\w+)=(\d+)(?= |$)/g)].map(([, name, value]) =>
      [kind ? `${kind}.${name}` : name!, Number(value)] as const);
  }));
  /** What `dry-run` said, under the names that `standing` gives to what it counts. */
  const said = (lines: string[]) => {
    const n = numbers(lines);
    return { due_chats: n.due_chats, due_messages: n.due_messages, requests: n["requests.rows"],
      consentPairs: n["consents.pairs"], consentRows: n["consents.rows"], calls: n["calls.calls"],
      participants: n["calls.participants"], profiles: n["profiles.accounts"],
      pairs: n["friendships.rows"]! + n["friendships.after_the_others"]!,
      finished: n["finished.accounts"]! + n["finished.after_the_others"]! };
  };
  const goneSince = async (before: Record<string, number>) => {
    const after = await standing();
    return Object.fromEntries(Object.entries(before).map(([kind, n]) => [kind, n - after[kind]!]));
  };

  it("counts in dry-run what the loop in the mode all then erases, kind by kind, and changes nothing", async () => {
    // Pairs ended long ago, one whose call a room holds, one too young, and requests to match.
    await seed("p", 3, 100);
    await seed("w", 1, 100);
    await seed("y", 1, 10);
    await hold("c_f_acct_w_b1", "2 hours");
    await sql(`INSERT INTO call_participants SELECT id, caller, 'seen_' || id FROM calls
      WHERE id IN ('c_f_acct_p_b1', 'c_f_acct_w_b1')`);
    // A deletion whose profile is due, one whose pair only waits for its row to go, and one that only waits for its stamp.
    const [d, l] = await two();
    await friends(d, l);
    await remove(d);
    const [e, m] = await two();
    const bare = await friends(e, m);
    await world.erased(e);
    await world.pairSteps(bare);
    const [f] = await two();
    await world.erased(f);
    await hashesGone();
    // The requests behind those friendships have run out long ago, as they would have by the day of an account.
    await sql("UPDATE friend_requests SET expires_at = expires_at - interval '700 hours'");
    await request("old_request", "p", 100);
    await request("young_request", "y", 10);

    const before = await standing();
    const dry = await erase("dry-run", { erasing: "all" });
    const check = await erase("check", { erasing: "all" });
    expect(await standing()).toEqual(before);
    expect(check.code).toBe(1);
    expect(check.lines.at(-1)).toBe("result=late");
    for (const output of [dry, check]) {
      expect(output.lines.join("\n")).not.toMatch(/acct_|c_f_|_request|[0-9a-f]{8}-[0-9a-f]{4}/);
    }

    for (let minutes = 0; minutes < 3; minutes++) await minute();
    const gone = await goneSince(before);
    expect(said(dry.lines)).toEqual(gone);
    expect(Object.values(gone).filter((n) => n <= 0), JSON.stringify(gone)).toEqual([]);
    const n = numbers(dry.lines);
    expect([n["calls.waiting_for_room"], n["friendships.rows"], n["finished.accounts"]]).toEqual([1, 1, 1]);
    // Once all is done, only what a room holds is left.
    expect(numbers((await erase("dry-run")).lines)).toMatchObject({ "calls.calls": 0, "calls.waiting_for_room": 1,
      "requests.rows": 0, "consents.pairs": 0, "profiles.accounts": 0, "friendships.rows": 0, "finished.accounts": 0 });
  });

  // F-T-052-1922, -1882: a call that the step does not take now is held, however young what holds it, never going.
  it.each<[string, string, (callId: string) => Promise<unknown>]>([
    ["cleanup", "a young room cleanup", (id) => hold(id, "1 minute")],
    ["provision", "a young room provisioning", (id) => sql(`INSERT INTO room_provisioning (call_id, kind, nonce, state)
      VALUES ($1, 'repair', $1, 'released')`, [id])],
    ["inbox", "a young pending webhook", (id) => sql(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name,
      room_sid, identity, participant_sid) VALUES ($1, 'participant_joined', 0, $1, 'RM_x', 'ident', 'PA_x')`, [id])],
    ["live", "a call that is still live", (id) => sql("UPDATE calls SET state = 'accepted' WHERE id = $1", [id])],
  ])("says in dry-run what a turn then erases: %s, %s", async (tag, _what, keep) => {
    await seed(`${tag}g`, 1, 100);
    await seed(`${tag}h`, 1, 100);
    await keep(`c_f_acct_${tag}h_b1`);
    await sql("INSERT INTO call_participants SELECT id, caller, 'seen_' || id FROM calls");
    const before = await standing();
    const dry = await erase("dry-run", { erasing: "all" });
    await minute();
    const gone = await goneSince(before);
    expect(dry.lines[5]).toBe("kind=calls calls=1 participants=1 held=1 waiting_for_room=0");
    expect(said(dry.lines)).toEqual(gone);
  });

  // F-T-052-1883: a line that the next turn still moves, and work of each kind that ended between it and where it goes.
  it("says in dry-run what a turn then erases: what the line has not passed yet", async () => {
    await seed("moved", 1, 60);
    await request("moved", "moved", 60);
    await closed("movedgone", hoursAgo(680));
    await sql(`WITH w AS (INSERT INTO consent_writers (friendship_id, account_id, writer)
        VALUES ('f_acct_moved_b1', 'acct_moved_a', gen_random_uuid()) RETURNING friendship_id, account_id, writer)
      INSERT INTO consent_ops SELECT friendship_id, account_id, writer, gen_random_uuid() FROM w`);
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '70 hours'");
    const before = await standing();
    const dry = await erase("dry-run", { erasing: "all" });
    await minute();
    const gone = await goneSince(before);
    expect(said(dry.lines)).toEqual(gone);
    expect(gone).toMatchObject({ due_chats: 1, requests: 1, consentPairs: 1, consentRows: 5, calls: 1, profiles: 1 });
  });

  // F-T-052-1921: while the loop waits for the clock a turn erases nothing. `go-on` helps when the clock is ahead only.
  it.each([["ahead", "30 days"], ["behind", "12 hours"]] as const)("says in dry-run what a turn then erases: the clock %s",
    async (clock, back) => {
      await seed(`clock${clock}`, 1, 100);
      await sql("UPDATE erase_line SET line = clock_timestamp() - $1::interval", [back]);
      const before = await standing();
      const dry = await erase("dry-run", { erasing: "all" });
      expect(dry.code).toBe(1);
      expect(dry.lines[0]).toBe(`status=erase_waits_for_clock reason=clock_${clock} now=nothing`);
      await minute();
      expect(await standing()).toEqual(before);
      if (clock === "behind") return expect(dry.lines).toHaveLength(1);
      await runEraseCommand(world.pool, ["go-on", "--yes"], () => undefined);
      await minute();
      expect(said(dry.lines)).toEqual(await goneSince(before));
    });

  const CHATS = /would_move_hours=\S+ due=\d+ late=(\d+)/;
  const ofKind = (kind: string) => new RegExp(`^kind=${kind} due=\\d+ late=(\\d+)`, "m");
  it.each<[string, number, number[], RegExp, (tag: string, hours: number) => Promise<unknown>]>([
    ["a chat", 60, [1, 1, 1], CHATS, (tag, hours) => pairLeft(tag, hours, "chat")],
    ["an account", 696, [1, 1, 1], ofKind("accounts"), (tag, hours) => closed(tag, hoursAgo(hours))],
    ["a friend request", 60, [0, 0, 1], ofKind("requests"),
      async (tag, hours) => { await pairLeft(tag, 50); await request(tag, tag, hours); }],
    ["a consent", 60, [0, 0, 1], ofKind("consents"), (tag, hours) => pairLeft(tag, hours, "consent")],
    ["a call", 60, [0, 0, 1], ofKind("calls"), (tag, hours) => pairLeft(tag, hours, "call")],
  ])("finds %s late from the hour of the log word on, and exits 1 for it by mode (off, chats, all)",
    async (kind, hours, codes, pattern, make) => {
      for (const [side, age, late] of [["early", hours - 1, 0], ["late", hours + 1, 1]] as const) {
        await make(`${kind.replaceAll(" ", "")}${side}`, age);
        const seen: number[] = [];
        for (const erasing of MODES) {
          const output = await erase("check", { erasing });
          seen.push(output.code);
          expect(pattern.exec(output.lines.join("\n"))?.[1], side).toBe(String(late));
          expect(output.lines.at(-1), side).toBe(output.code ? "result=late" : "result=ok");
        }
        expect(seen, side).toEqual(late ? codes : [0, 0, 0]);
        expect(await minute(), side).toEqual(late ? ["erase_late"] : []);
      }
    });

  it("counts a call as waiting for a room once a room has held it an hour, and never as late", async () => {
    await pairLeft("r", 100, "call");
    for (const [age, waiting] of [["59 minutes", 0], ["61 minutes", 1]] as const) {
      await sql("DELETE FROM room_cleanup");
      await hold("c_f_acct_r_b1", age);
      const check = await erase("check", { erasing: "all" });
      expect(check.code, age).toBe(0);
      expect(check.lines[4], age).toContain(`kind=calls due=1 late=0 waiting_for_room=${waiting} `);
      expect((await erase("dry-run")).lines[5], age)
        .toBe(`kind=calls calls=0 participants=0 held=1 waiting_for_room=${waiting}`);
    }
    // F-T-052-2000: two kinds of room work hold the one call; it is counted once.
    await sql(`INSERT INTO room_provisioning (call_id, kind, nonce, state, started_at)
      VALUES ('c_f_acct_r_b1', 'repair', 'c_f_acct_r_b1', 'released', now() - interval '61 minutes')`);
    expect((await erase("check")).lines[4]).toContain(" waiting_for_room=1 ");
  });

  // F-T-052-1820: the room is not what keeps a live call, so no room work excuses it.
  it.each([["accepted", 1], ["declined", 0]] as const)("counts a %s call that young room work holds in late=%i",
    async (state, late) => {
      await pairLeft(state, 100, "call");
      await sql("UPDATE calls SET state = $1", [state]);
      await hold(`c_f_acct_${state}_b1`, "5 minutes");
      const check = await erase("check", { erasing: "all" });
      expect(check.lines[4]).toContain(`kind=calls due=1 late=${late} waiting_for_room=0 `);
      expect([check.code, check.lines.at(-1)]).toEqual([late, late ? "result=late" : "result=ok"]);
    });

  it("names the day on which each deleted account is due to be finished, with how many", async () => {
    const noon = new Date().setUTCHours(12, 0, 0, 0);
    const at = (days: number) => new Date(noon - days * 86_400_000);
    for (const [id, days] of [["one", 10], ["two", 10], ["over", 40], ["finished", 40]] as const) await closed(id, at(days));
    // F-T-052-2000: a finished account does not count in its day.
    expect(await eraseProfileStep(world.pool, "finished")).toBe(true);
    await sql("UPDATE accounts SET erased_at = now() WHERE id = 'finished'");
    const day = (days: number) => new Date(at(days).getTime() + 720 * 3_600_000).toISOString().slice(0, 10);
    expect((await erase("check")).lines.filter((line) => line.startsWith("account_day=")))
      .toEqual([`account_day=${day(40)} accounts=1`, `account_day=${day(10)} accounts=2`]);
    // F-T-052-2000: a sign-in hash is old from an hour after its end, not from its end.
    await sql(`INSERT INTO account_erasures (account_id, asked_at, due_at, sign_in_hash, sign_in_kept_until)
      SELECT id, closed_at, closed_at, id, now() FROM accounts WHERE id = 'one'`);
    for (const [ago, old] of [["59 minutes", 0], ["61 minutes", 1]] as const) {
      await sql("UPDATE account_erasures SET sign_in_kept_until = now() - $1::interval", [ago]);
      expect((await erase("check")).lines[0], ago).toContain(` old_hashes=${old} `);
    }
  });

  // F-T-052-1880, -1920: each kind has rows that count and rows that do not, and its own age of the oldest.
  it("counts each kind from its own rows, and says how old the oldest of each is", async () => {
    await seed("every", 1, 100); // a chat, a consent and a call that are due and late
    await seed("recent", 1, 10); // the same three, of a pair that is not due
    for (const [id, tag, hours] of [["old", "every", 90], ["mid", "every", 50], ["young", "recent", 10]] as const) {
      await request(id, tag, hours);
    }
    for (const [id, hours] of [["due", 700], ["done", 710], ["soon", 680], ["young", 100]] as const) {
      await closed(id, hoursAgo(hours));
    }
    expect(await eraseProfileStep(world.pool, "done")).toBe(true);
    // Three pairs of the erased profile: two rows that can go now, and one that still waits for its chat.
    await sql(`WITH people AS (INSERT INTO accounts (id, handle, terms_version, declared_adult)
        SELECT 'q' || g, 'q' || g, current_date, true FROM generate_series(1, 3) g)
      INSERT INTO friendships (id, account_a, account_b, since, chat_erased_at)
        SELECT 'f_q' || g, 'done', 'q' || g, now() - interval '900 hours', CASE WHEN g < 3 THEN now() END
        FROM generate_series(1, 3) g`);
    for (const id of ["f_q1", "f_q2", "f_q3"]) await world.STEPS.consent(id); // a new row has consent columns to empty
    const lines = (await erase("check")).lines;
    expect(lines[0]).toMatch(/ due=2 late=2 old_hashes=0 waiting_for_clock=false oldest_hours=710\.0$/);
    expect(lines.filter((line) => line.startsWith("kind="))).toEqual([
      "kind=requests due=2 late=1 oldest_hours=90.0",
      "kind=consents due=1 late=1 oldest_hours=100.0",
      "kind=calls due=1 late=1 waiting_for_room=0 oldest_hours=100.0",
      "kind=profiles due=2 oldest_hours=700.0",
      "kind=friendships due=2",
      "kind=accounts due=3 late=2 oldest_hours=710.0",
    ]);
  });

  it("counts in dry-run to where the next turn puts the line, and says if the loop waits for the clock", async () => {
    await seed("o", 1, 100);
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '30 days'");
    // F-T-052-2000: 30 days back, the line would move 720 - 48 hours.
    expect((await erase("check")).lines[0]).toMatch(/ would_move_hours=672\.0 due=0 late=1 old_hashes=0 waiting_for_clock=true /);
    // F-T-052-1921: while the loop waits, nothing is erased now; the counts are those of the turn after `go-on`.
    const dry = await erase("dry-run");
    expect([dry.code, ...dry.lines.slice(0, 3)]).toEqual([1,
      "status=erase_waits_for_clock reason=clock_ahead now=nothing", "after_go_on:", "due_chats=1 due_messages=1"]);
    const [, line, countedTo] = /^line=(\S+) counted_to=(\S+) waiting_for_clock=true$/.exec(dry.lines[3]!)!;
    expect(Date.parse(countedTo!) - Date.parse(line!)).toBeGreaterThan(27 * 86_400_000);

    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '12 hours'"); // F-T-052-2000: behind
    expect((await erase("check")).lines[0]).toMatch(/ waiting_for_clock=true /);

    await sql("DELETE FROM erase_line");
    expect(await erase("dry-run")).toEqual({ code: 1, lines: ["status=erase_waits_for_clock reason=missing_line"] });
    await sql("TRUNCATE accounts CASCADE"); // nothing is late: the missing row alone is the failure
    const check = await erase("check");
    expect(check.code).toBe(1);
    expect(check.lines[0]).toBe("status=erase_waits_for_clock reason=missing_line due=0 late=0 old_hashes=0 oldest_hours=none");
    expect(check.lines.at(-1)).toBe("result=late");
  });

  it.each(["check", "dry-run"] as const)("reads %s in one snapshot that can write nothing", async (command) => {
    const tag = command.replace("-", ""); // a call id is taken for good, so each case has its own
    await seed(tag, 1, 100);
    let settings: unknown[] | undefined;
    const pool = tapped(async (text, run, db) => {
      if (!settings && text.includes("FROM friend_requests r")) {
        await request("during", tag, 100); // committed by another connection while the report reads
        settings = (await db.query(`SELECT current_setting('transaction_read_only') AS only,
          current_setting('transaction_isolation') AS level`)).rows;
      }
      return run();
    });
    const count = command === "check" ? "kind=requests due=0 late=0 oldest_hours=none" : "kind=requests rows=0";
    expect((await erase(command, {}, pool)).lines).toContain(count);
    expect(settings).toEqual([{ only: "on", level: "repeatable read" }]);
    expect((await erase(command)).lines).not.toContain(count);
  });

  // F-T-052-2041: dry-run counts all that is due once the line has moved, which the loop may take in several turns.
  it("counts in dry-run all that is due, though one turn takes up no more than 500 requests", async () => {
    await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
      SELECT 'acct_many_' || g, 'acct_many_' || g, current_date, true FROM generate_series(0, 501) g`);
    await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
      SELECT 'many_' || g, 'acct_many_0', 'acct_many_' || g, 'new_here', 'declined', now() - interval '900 hours',
        now() - interval '60 hours' FROM generate_series(1, 501) g`);
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '96 hours'"); // the loop waits for the clock
    const left = async () => (await sql<{ n: number }>("SELECT count(*)::int AS n FROM friend_requests"))[0]!.n;
    const counted = async () => numbers((await erase("dry-run", { erasing: "all" })).lines)["requests.rows"];
    expect(await counted()).toBe(501);
    expect(await runEraseCommand(world.pool, ["go-on", "--yes"], () => {})).toBe(0);
    expect(await minute()).not.toContain("erase_failed");
    const rest = await left();
    expect(501 - rest).toBeGreaterThan(0);
    expect(501 - rest).toBeLessThanOrEqual(500);
    expect(await counted()).toBe(rest);
    for (let turn = 0; turn < 5 && await left() > 0; turn += 1) await minute();
    expect([await left(), await counted()]).toEqual([0, 0]);
  });

  /**
   * Runs a report that has to wait for friend_requests until the hour that `set` chose has struck. Every run's counts
   * have to agree with each other (F-T-052-2071). The counts of a run whose statement began before the hour are returned;
   * after a late start the hour is set anew, with more room.
   */
  async function acrossTheHour(set: (hour: Date) => Promise<unknown>, start: () => ReturnType<typeof erase>,
    counts: (report: { lines: string[] }) => unknown[]) {
    for (const ahead of [2, 4, 6]) {
      // F-T-052-2042: one time from the database, and both the rows and the limits come from it.
      const [{ hour, after }] = await sql<{ hour: Date; after: Date }>(`SELECT t + make_interval(secs => $1) AS hour,
        t + make_interval(secs => $1 + 1) AS after FROM (SELECT clock_timestamp() AS t) c`, [ahead]) as [{ hour: Date; after: Date }];
      await set(hour);
      const holder = await world.pool.connect();
      let running: ReturnType<typeof erase> | undefined;
      let early = false;
      try {
        await holder.query("BEGIN");
        await holder.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");
        running = start();
        await vi.waitFor(async () => {
          // By the lock and not by the statement's text, which the server cuts short long before the table's name. Its
          // start is the time it judges by, however late it is looked at.
          const [seen] = await sql<{ early: boolean }>(`SELECT a.query_start < $1 AS early FROM pg_locks l
            JOIN pg_stat_activity a ON a.pid = l.pid WHERE l.relation = 'friend_requests'::regclass AND NOT l.granted
              AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())`, [hour]);
          expect(seen).toBeDefined();
          early = seen!.early;
        }, { timeout: 10_000 });
        await sql("SELECT pg_sleep(EXTRACT(EPOCH FROM ($1::timestamptz - clock_timestamp())))", [after]);
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
      const seen = counts(await running);
      expect(new Set(seen).size, `one report, two times: ${seen}`).toBe(1);
      if (early) return seen;
    }
    throw new Error("the report never began to wait before its hour");
  }

  // F-T-052-1924: a pair and a request come to their late hour while the report waits for a lock.
  it("judges every count of one report at one time", async () => {
    await seed("edge", 1, 1);
    await request("edge", "edge", 1);
    // The chats, requests, consents and calls of the pair, which all come to their late hour together.
    const late = ({ lines }: { lines: string[] }) => [0, 2, 3, 4].map((at) => / late=(\d+)/.exec(lines[at]!)?.[1]);
    const texts: string[] = [];
    const pool = tapped((text, run) => { texts.push(text); return run(); });
    const across = await acrossTheHour(async (hour) => {
      await sql("UPDATE friendships SET removed_at = $1::timestamptz - interval '60 hours'", [hour]);
      await sql("UPDATE friend_requests SET expires_at = $1::timestamptz - interval '60 hours'", [hour]);
    }, () => { texts.length = 0; return erase("check", {}, pool); }, late);
    expect(across).toEqual(["0", "0", "0", "0"]);
    expect(late(await erase("check"))).toEqual(["1", "1", "1", "1"]); // the hour has passed by now
    // F-T-052-2000: nor now(), which is the start of the transaction and not of the statement.
    expect(texts.filter((text) => /(clock_timestamp|\bnow)\(\)/.test(text))).toEqual([]);
    expect(texts.filter((text) => text.includes("statement_timestamp()"))).toHaveLength(1);
  });

  // F-T-052-1923: a pair comes to its 48 hours while the preview waits for a lock.
  it("counts all of dry-run at one time", async () => {
    await seed("drift", 1, 1);
    const counts = ({ lines }: { lines: string[] }) => {
      const n = numbers(lines);
      return [n.due_chats, n.due_messages, n["consents.pairs"], n["calls.calls"]];
    };
    const across = await acrossTheHour((hour) => sql(
      "UPDATE friendships SET removed_at = $1::timestamptz - interval '48 hours'", [hour]),
    () => erase("dry-run"), counts);
    expect(across).toEqual([0, 0, 0, 0]);
    expect(counts(await erase("dry-run"))).toEqual([1, 1, 1, 1]); // the hour has passed by now
  });

  // D-400: a statement this large is compiled for longer than it runs. This pool's own connections have JIT on.
  it("reads with JIT off", async () => {
    let jit: unknown;
    await erase("check", {}, tapped(async (text, run, db) => {
      if (text.includes("FROM friend_requests r")) jit = (await db.query("SHOW jit")).rows;
      return run();
    }));
    expect(jit).toEqual([{ jit: "off" }]);
  });

  it.each(["check", "dry-run"] as const)("ends %s in a fixed word when it cannot be read in its time", async (command) => {
    const holder = await world.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE friend_requests IN ACCESS EXCLUSIVE MODE");
      const from = performance.now();
      expect(await erase(command, { budgetMs: 500 })).toEqual({ code: 1, lines: ["erase_timed_out"] });
      expect(performance.now() - from).toBeLessThan(5_000); // this pool has a longer limit of its own
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    // Any other failure is not this word: the command line says erase_failed for it.
    const broken = tapped((text, run) => {
      if (text.includes("friend_requests")) throw new Error("x");
      return run();
    });
    await expect(erase(command, {}, broken)).rejects.toThrow("x");
  });

  // F-T-052-1881: a cut connection emits on its client; without a listener the process ends in a raw error.
  it.each(["check", "dry-run"] as const)("ends %s in erase_failed alone when its connection is cut as it reads", async (command) => {
    const url = new URL(world.pool.options.connectionString!);
    // F-T-052-2010: pg_stat_activity is of the whole server, where another copy of this suite may run.
    const name = `report_cut_${command}_${randomUUID().slice(0, 8)}`;
    url.searchParams.set("application_name", name);
    const holder = await world.pool.connect();
    let child: ReturnType<typeof spawn> | undefined;
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE friendships IN ACCESS EXCLUSIVE MODE");
      child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("./main.ts", import.meta.url)), command],
        { env: { ...process.env, DEPLOY_ENV: "test", ERASING: "chats", DATABASE_URL: url.href } });
      let out = "", err = "";
      child.stdout!.on("data", (data) => { out += data; });
      child.stderr!.on("data", (data) => { err += data; });
      const ended = new Promise((done) => child!.on("close", done));
      await vi.waitFor(async () => expect(await sql(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
        WHERE application_name = $1 AND datname = current_database() AND wait_event_type = 'Lock'`, [name]))
        .toHaveLength(1), { timeout: 10_000 });
      expect([await ended, out, err]).toEqual([1, "", "erase_failed\n"]);
    } finally {
      child?.kill();
      await holder.query("ROLLBACK");
      holder.release();
    }
  });
});
