// Questions 3, 4, 5, 6 on a real database (port 5433, own database).
// @ts-nocheck
import { allQueues } from "@erase/all-queues.js";
import { callEraseWorkSql } from "@erase/call-step.js";
import { eraseChatStep } from "@erase/chat-step.js";
import { consentEraseWorkSql, eraseConsentStep } from "@erase/consent-step.js";
import { deletedAtSql, dueForChatEraseSql, dueForProfileEraseSql, dueForRequestEraseSql, endedForGoodAtSql } from "@erase/ended.js";
import { accountEraseWorkSql, bareEraseWorkSql } from "@erase/last-step.js";
import { createEraseLoop } from "@erase/loop.js";
import { eraseRequestStep } from "@erase/request-step.js";
import { lastStepWorld } from "@erase/test-last-step.js";

const world = lastStepWorld({ chat: eraseChatStep, consent: eraseConsentStep });
const { sql, two, friends, remove, tapped, hashesGone } = world;
afterEach(async () => { await sql("TRUNCATE accounts CASCADE"); await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'"); });

const era = async () => Number((await sql("SELECT era FROM consent_era"))[0].era);
async function loopOn(pool, extra = {}) {
  const words = []; let clock = 0;
  const made = createEraseLoop({ pool, mode: "all", consentEra: await era(), warn: (w) => words.push(w), now: () => clock,
    pause: async (ms) => { clock += ms; }, ...extra });
  return { made, words, minute: async () => { await made.tick(); clock += 60_000; } };
}

it("3: each list gives exactly what the same question without the narrowing gives, for every way to end", async () => {
  // Each side: open, barred, closed, asked while suspended, asked and closed (each order of times); the pair itself.
  const sides = ["open", "barred", "closed30", "closed100", "closed800", "asked30", "asked100", "asked800", "asked800closed30", "asked30closed800"];
  const removed = [null, 30, 48, 100, 800];
  let n = 0;
  const people = [], pairs = [];
  for (const a of sides) for (const b of sides) for (const r of removed) {
    n++;
    const ids = [`acct_${String(n).padStart(4, "0")}a`, `acct_${String(n).padStart(4, "0")}b`];
    people.push([ids[0], a], [ids[1], b]);
    pairs.push([`f_${String(n).padStart(4, "0")}`, ids[0], ids[1], r]);
  }
  const hours = (text, word) => { const m = new RegExp(`${word}(\\d+)`).exec(text); return m ? Number(m[1]) : null; };
  await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult) SELECT id, id, current_date, true FROM unnest($1::text[]) id`, [people.map(([id]) => id)]);
  await sql(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at)
    SELECT id, a, b, now() - interval '900 hours', now(), now() - make_interval(hours => r) FROM unnest($1::text[], $2::text[], $3::text[], $4::int[]) t(id, a, b, r)`,
  [0, 1, 2, 3].map((i) => pairs.map((p) => p[i])));
  await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) SELECT 'c_' || id, id, account_a, account_b, 'declined', now(), now() FROM friendships`);
  for (const [id, state] of people) {
    const closed = hours(state, "closed"), asked = hours(state, "asked");
    if (state === "barred" || (asked && !closed)) await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [id]);
    if (closed) await sql("UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(), closed_at = now() - make_interval(hours => $2::int) WHERE id = $1", [id, closed]);
    if (asked) await sql("INSERT INTO account_erasures (account_id, asked_at, due_at) SELECT $1, now() - make_interval(hours => $2::int), now()", [id, asked]);
  }
  // Every fifth profile that is due is erased already, so the bare list and the last list have work.
  await sql(`UPDATE accounts a SET email_confirmed_at = NULL, client_version = NULL, quiet_hours = NULL, interests = '{}', languages = '{}',
    bio = '', age_assurance = 'declared', terms_version = NULL, declared_adult = false, receive_calls = false, practice_requests = false,
    call_settings_revision = 1, profile_set = false, profile_erased_at = now() WHERE ${dueForProfileEraseSql("a")} AND right(id, 2) IN ('0a', '5b')`);
  await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
    SELECT 'r' || g, 'acct_0001a', 'acct_0001b', 'new_here', 'declined', now() - interval '900 hours', now() - make_interval(hours => g) FROM generate_series(1, 200) g`);
  const plain = [
    ["friend_requests r", dueForRequestEraseSql("r"), "r.expires_at", "r.id"],
    ["friendships f", `${dueForChatEraseSql("f")} AND ${consentEraseWorkSql("f")}`, endedForGoodAtSql("f"), "f.id"],
    ["friendships f", `${dueForChatEraseSql("f")} AND ${callEraseWorkSql("f")}`, endedForGoodAtSql("f"), "f.id"],
    ["accounts a", `a.profile_erased_at IS NULL AND ${dueForProfileEraseSql("a")}`, deletedAtSql("a"), "a.id"],
    ["friendships f", bareEraseWorkSql("f"), "1", "f.id"],
    ["accounts a", accountEraseWorkSql("a"), "1", "a.id"],
  ];
  const sizes = [];
  for (const lineHours of [0, 24, 48, 90, 400, 2000]) {
    await sql("UPDATE erase_line SET line = now() - make_interval(hours => $1::int)", [lineHours]);
    const queues = allQueues(world.pool, { consentEra: await era(), limit: 100_000, failed: () => undefined });
    const row = [];
    for (const [k, [from, where, at, id]] of plain.entries()) {
      const want = (await sql(`SELECT ${id} AS id FROM ${from} WHERE ${where} ORDER BY ${at}, ${id}`)).map((r) => r.id);
      const got = (await queues[k].list(undefined)).map((r) => r.id);
      expect(got.length, `list ${k} line ${lineHours}`).toBe(want.length);
      expect([...got].sort()).toEqual([...want].sort());
      if (k !== 4 && k !== 5) expect(got).toEqual(want);
      // With a mark in the middle: the same set, turned.
      if (got.length > 3) {
        const all = await queues[k].list(undefined), m = Math.floor(all.length / 2);
        expect((await queues[k].list(all[m])).map((r) => r.id)).toEqual([...got.slice(m + 1), ...got.slice(0, m + 1)]);
      }
      row.push(got.length);
    }
    sizes.push([lineHours, row]);
  }
  console.log("3: 500 pairs, 1000 accounts; list sizes by line:", JSON.stringify(sizes));
});

// One whole deletion and one living block, with everything that hangs on them.
async function story() {
  const [d, l] = await two();
  await friends(d, l);
  const m = await world.people.person();
  await friends(l, m);
  await world.people.askFriend(d, await world.people.person());
  await world.people.block(l, m);
  await sql("UPDATE friendships SET removed_at = now() - interval '100 hours' WHERE removed_at IS NOT NULL");
  await remove(d);
  await sql("UPDATE friend_requests SET expires_at = expires_at - interval '700 hours'");
  await hashesGone();
  return { d, l, m };
}
const END = async ({ d, l, m }) => (await sql(`SELECT
  (SELECT erased_at IS NOT NULL AND profile_erased_at IS NOT NULL FROM accounts WHERE id = $1) AS done,
  (SELECT count(*)::int FROM accounts WHERE id = ANY($2) AND (profile_erased_at IS NOT NULL OR erased_at IS NOT NULL)) AS others,
  (SELECT count(*)::int FROM friendships WHERE $1 IN (account_a, account_b)) AS of_d,
  (SELECT count(*)::int FROM friendships WHERE chat_erased_at IS NOT NULL AND warmed_up_at IS NULL) AS bare,
  (SELECT count(*)::int FROM friendships) AS pairs, (SELECT count(*)::int FROM messages) AS messages,
  (SELECT count(*)::int FROM calls) AS calls, (SELECT count(*)::int FROM friend_requests) AS requests,
  (SELECT count(*)::int FROM consents) + (SELECT count(*)::int FROM consent_ops) + (SELECT count(*)::int FROM consent_writers)
    + (SELECT count(*)::int FROM consent_owners) + (SELECT count(*)::int FROM pair_notice) AS consent`, [d.accountId, [l.accountId, m.accountId]]))[0];
const WANT = { done: true, others: 0, of_d: 0, bare: 1, pairs: 1, messages: 0, calls: 0, requests: 0, consent: 0 };

it("4 and 5: a stop (close) at any statement, a crash at any statement, a COMMIT whose answer is lost: the same end", async () => {
  const told = {};
  for (const way of ["close", "crash", "lost commit"] as const) {
    let runs = 0, words = 0, afterClose = 0, most = 0;
    for (let at = 1; ; at++) {
      const who = await story();
      let seen = 0, hit = false, since = 0, commits = 0;
      let first;
      const pool = tapped(async (text, run) => {
        if (hit && way === "close") { since++; if (/^COMMIT/.test(text)) commits++; }
        if (hit && way === "crash" && text !== "ROLLBACK") throw new Error("gone");
        const result = await run();
        const counts = way === "lost commit" ? /^COMMIT/.test(text) : text !== "ROLLBACK";
        if (counts && ++seen === at) {
          hit = true;
          if (way === "close") void first.made.close();
          else if (way === "crash") throw new Error("gone");
          else throw new Error("Query read timeout");
        }
        return result;
      });
      first = await loopOn(pool);
      await first.minute();
      await first.made.close();
      if (hit) { runs++; most = Math.max(most, since); if (commits > 1) afterClose++; if (first.words.includes("erase_failed")) words++; }
      const second = await loopOn(world.pool);
      for (let i = 0; i < 2; i++) await second.minute();
      expect(await END(who), `${way} at ${at}`).toEqual(WANT);
      await sql("TRUNCATE accounts CASCADE");
      if (!hit) break;
    }
    told[way] = { runs, words, statementsAfterClose: most, moreThanOneCommitAfterClose: afterClose };
  }
  console.log("4/5:", JSON.stringify(told));
  expect(told.close.runs).toBeGreaterThan(30);
});

const seedPairs = (tag, pairs, hours) => sql(`
  WITH people AS (INSERT INTO accounts (id, handle, terms_version, declared_adult)
    SELECT id, id, current_date, true FROM (SELECT $1 || 'a' AS id UNION ALL SELECT $1 || 'b' || g FROM generate_series(1, $2::int) g) n RETURNING id),
  made AS (INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at)
    SELECT 'f_' || id, $1 || 'a', id, now() - interval '400 hours', now(), now() - make_interval(hours => $3::int)
    FROM people WHERE id <> $1 || 'a' RETURNING id, account_a, account_b),
  said AS (INSERT INTO messages (id, friendship_id, sender, text, sent_at) SELECT 'm_' || id, id, account_a, 'x', now() FROM made)
  INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
    SELECT 'c_' || id, id, account_a, account_b, 'declined', now(), now() FROM made`, [`acct_${tag}_`, pairs, hours]);

it("5: two servers at once: the same end, nobody throws", async () => {
  const who = await story();
  await seedPairs("s", 120, 55);
  const real = { now: () => performance.now(), pause: (ms) => new Promise((done) => setTimeout(done, ms)) };
  const [a, b] = [await loopOn(world.pool, real), await loopOn(world.pool, real)];
  const from = performance.now();
  await Promise.all([a.made.tick(), b.made.tick()]);
  const first = Math.round(performance.now() - from);
  await Promise.all([a.made.tick(), b.made.tick()]);
  console.log("5: first minute of both ms", first, "words", a.words, b.words);
  const end = await END(who);
  expect({ ...end, bare: 0, pairs: 0 }).toEqual({ ...WANT, bare: 0, pairs: 0 });
  expect(end.pairs).toBe(121);
  expect(end.bare).toBe(121);
});

it("4: work of all kinds at once, real clock: how much goes in a minute", async () => {
  await seedPairs("big", 100, 100);
  await sql(`INSERT INTO messages (id, friendship_id, sender, text, sent_at) SELECT 'n' || g, 'f_acct_big_b1', 'acct_big_a', 'x', now() FROM generate_series(1, 30000) g`);
  await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
    SELECT 'r' || g, 'acct_big_a', 'acct_big_b' || g, 'new_here', 'declined', now() - interval '900 hours', now() - interval '100 hours' FROM generate_series(1, 100) g`);
  await sql(`UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(), closed_at = now() - interval '690 hours' WHERE id LIKE 'acct_big_b%'`);
  await sql("ANALYZE");
  const real = { now: () => performance.now(), pause: (ms) => new Promise((done) => setTimeout(done, ms)) };
  const run = await loopOn(world.pool, real);
  const left = async () => (await sql(`SELECT (SELECT count(*)::int FROM friendships WHERE chat_erased_at IS NULL) AS chats,
    (SELECT count(*)::int FROM friend_requests) AS requests, (SELECT count(*)::int FROM friendships WHERE warmed_up_at IS NOT NULL) AS consents,
    (SELECT count(*)::int FROM calls) AS calls, (SELECT count(*)::int FROM accounts WHERE closed_at IS NOT NULL AND profile_erased_at IS NULL) AS profiles,
    (SELECT count(*)::int FROM friendships) AS bare, (SELECT count(*)::int FROM accounts WHERE closed_at IS NOT NULL AND erased_at IS NULL) AS stamps`))[0];
  const rows = [["start", await left()]];
  for (let minute = 1; minute <= 8; minute++) {
    const from = performance.now();
    await run.made.tick();
    const now = await left();
    rows.push([minute, Math.round(performance.now() - from), now]);
    if (!now.stamps && !now.chats) break;
  }
  for (const row of rows) console.log("4:", JSON.stringify(row));
  console.log("4: words", JSON.stringify(run.words));
  expect((await left()).stamps).toBe(0);
});

it("6: the request step with an id: that one or none; without one the oldest, and the same statement as before", async () => {
  await seedPairs("q", 3, 100);
  const make = (id, hours) => sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
    VALUES ($1, 'acct_q_a', 'acct_q_b1', 'new_here', 'declined', now() - interval '900 hours', now() - make_interval(hours => $2::int))`, [id, hours]);
  for (const [id, hours] of [["one", 400], ["two", 300], ["three", 200], ["fresh", 47]]) await make(id, hours);
  const ids = async () => (await sql("SELECT id FROM friend_requests ORDER BY expires_at")).map((r) => r.id);
  expect(await eraseRequestStep(world.pool, "none")).toBe("nothing_due");
  expect(await eraseRequestStep(world.pool, "")).toBe("nothing_due");
  expect(await eraseRequestStep(world.pool, "fresh")).toBe("nothing_due");
  expect(await ids()).toEqual(["one", "two", "three", "fresh"]);
  expect(await eraseRequestStep(world.pool, "two")).toBe("erased");
  expect(await ids()).toEqual(["one", "three", "fresh"]);
  const texts = [];
  expect(await eraseRequestStep(tapped((text, run) => { texts.push(text); return run(); }))).toBe("erased");
  expect(texts.find((t) => t.includes("ORDER BY expires_at, id LIMIT 1"))).not.toContain("$1");
  expect(await ids()).toEqual(["three", "fresh"]);
  // Gone to another server between the list and the step.
  expect(await eraseRequestStep(world.pool, "one")).toBe("nothing_due");
});
