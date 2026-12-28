// Part 1, question 2 (round 2): what `erase dry-run` says against what the loop in the mode `all` does, with the database clock
// held still at one time T in every statement of both, so that ages can stand exactly on each border and one microsecond on
// either side. A third voice, a model in JavaScript from the README's words, says what should go and what is held.
// @ts-nocheck
import { eraseChatStep } from "@erase/chat-step.js";
import { eraseConsentStep } from "@erase/consent-step.js";
import { createEraseLoop } from "@erase/loop.js";
import { runEraseCommand } from "@erase/main.js";
import { lastStepWorld } from "@erase/test-last-step.js";

const world = lastStepWorld({ chat: eraseChatStep, consent: eraseConsentStep });
const { sql } = world;
const H = 3_600_000_000, DAY48 = 48 * H; // microseconds
const WORLDS = Number(process.env.WORLDS ?? 150), SEED = Number(process.env.SEED ?? 41), LIVE = process.env.LIVE !== "0";
const EDGE = [-1, 0, 1];
const ENDS = [1, 24, 47.9, 48, 48, 48, 49, 60, 71, 72, 72, 73, 100, 600, 671, 672, 672, 672, 673, 696, 720, 800];
// How far the line lies behind T: behind (< 24), its border, ordinary, the other border (72), ahead.
const LINES = [0, 12, 24, 24, 24, 30, 48, 48, 48.01, 50, 60, 72, 72, 72, 73, 200, 900];
const CONSENT = ["consent_ops", "consent_writers", "consent_owners", "consents", "pair_notice"];
const TIME = (n) => `($1::timestamptz - $${n}::bigint * interval '1 microsecond')`;
let made = 0;

/** A pool on which every statement reads the clock as `T`. */
function frozen(T) {
  const at = (text) => text.replace(/\b(?:clock|statement)_timestamp\(\)/g, `'${T}'::timestamptz`);
  const say = (q) => typeof q === "string" ? at(q) : { ...q, text: at(q.text) };
  return Object.create(world.pool, {
    query: { value: (q, values) => world.pool.query(say(q), values) },
    connect: { value: async (done) => {
      if (done) throw new Error("no callback here");
      const db = await world.pool.connect();
      return Object.create(db, { release: { value: (e) => db.release(e) }, query: { writable: true, value: (q, values) => db.query(say(q), values) } });
    } },
  });
}

function draw(rnd) {
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const back = () => Math.round(pick(ENDS) * H) + pick(EDGE);
  const line = Math.round(pick(LINES) * H) + pick(EDGE);
  const people = Array.from({ length: 2 + Math.floor(rnd() * 4) }, () => {
    const state = pick(["open", "open", "barred", "closed", "asked", "asked"]);
    const gone = state === "closed" || state === "asked" ? back() : null;
    return { id: `n${String(++made).padStart(7, "0")}`, state, gone, profile: gone !== null && gone >= 672 * H + 1 && rnd() < 0.4 };
  });
  const pairs = []; let live = !LIVE;
  for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
    if (rnd() < 0.35) continue;
    const a = people[i], b = people[j], removed = rnd() < 0.5 ? back() : null;
    const ends = [removed, a.gone, b.gone].filter((h) => h !== null);
    const ended = ends.length ? Math.max(...ends) : null;
    const chat = !(ended !== null && ended >= DAY48 && rnd() < 0.5);
    const calls = Array.from({ length: Math.floor(rnd() * 3) }, () => {
      const held = {};
      for (const t of ["room_cleanup", "room_provisioning", "livekit_inbox"]) if (rnd() < 0.15) held[t] = pick([5 * 60e6, H - 1, H, H + 1, 90 * H]);
      const done = rnd() < 0.15; // a webhook that is worked off holds nothing
      const use = !live && rnd() < 0.15; live ||= use;
      return { id: `c${++made}`, state: use ? pick(["ringing", "accepted"]) : pick(["ended", "declined", "expired", "cancelled"]), use, held, done, people: Math.floor(rnd() * 3) };
    });
    pairs.push({ id: `f${++made}`, a, b, removed, ended, chat, messages: chat ? pick([0, 1, 2, 3, 3, 520]) : 0,
      consent: pick(["none", "none", "rows", "many", "columns"]), calls });
  }
  const requests = Array.from({ length: Math.floor(rnd() * 4) }, () => ({ id: `r${++made}`, back: back(), from: people[0], to: people[1],
    status: pick(["declined", "expired", "accepted", "cancelled"]) }));
  return { line, people, pairs, requests };
}

async function make(T, { line, people, pairs, requests }) {
  for (const p of people) {
    await sql("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $1, current_date, true)", [p.id]);
    if (p.state === "barred" || p.state === "asked") await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [p.id]);
    if (p.state === "closed") await sql(`UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(), closed_at = ${TIME(3)} WHERE id = $2`, [T, p.id, p.gone]);
    if (p.state === "asked") await sql(`INSERT INTO account_erasures (account_id, asked_at, due_at) SELECT $2, ${TIME(3)}, now()`, [T, p.id, p.gone]);
  }
  for (const f of pairs) {
    await sql(`INSERT INTO friendships (id, account_a, account_b, since, removed_at, chat_erased_at)
      VALUES ($2, $3, $4, now() - interval '3000 hours', ${TIME(5)}, CASE WHEN $6 THEN NULL ELSE now() END)`, [T, f.id, f.a.id, f.b.id, f.removed, f.chat]);
    if (f.consent !== "rows" && f.consent !== "many") for (const t of CONSENT) await sql(`DELETE FROM ${t} WHERE friendship_id = $1`, [f.id]);
    if (f.consent === "columns") await sql("UPDATE friendships SET warmed_up_at = now() WHERE id = $1", [f.id]);
    if (f.consent === "many") {
      await sql("INSERT INTO consents (friendship_id, account_id) VALUES ($1, $2)", [f.id, f.a.id]);
      await sql("INSERT INTO consent_writers (friendship_id, account_id, writer) SELECT $1, $2, gen_random_uuid() FROM generate_series(1, 3)", [f.id, f.b.id]);
      await sql(`INSERT INTO consent_ops (friendship_id, account_id, writer, op) SELECT friendship_id, account_id, writer, gen_random_uuid()
        FROM consent_writers, generate_series(1, 2) WHERE friendship_id = $1`, [f.id]);
    }
    if (f.messages) await sql(`INSERT INTO messages (id, friendship_id, sender, text, sent_at) SELECT $1::text || '_' || g, $1::text, $2, 'TOP_SECRET', now() FROM generate_series(1, $3::int) g`, [f.id, f.a.id, f.messages]);
    for (const c of f.calls) {
      await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES ($1, $2, $3, $4, $5, now(), now())`, [c.id, f.id, f.a.id, f.b.id, c.state]);
      for (const who of [f.a, f.b].slice(0, c.people)) await sql("INSERT INTO call_participants (call_id, account_id, identity) VALUES ($1, $2, $3)", [c.id, who.id, `i${++made}`]);
      if (c.held.room_cleanup) await sql(`INSERT INTO room_cleanup (call_id, created_at) VALUES ($2, ${TIME(3)})`, [T, c.id, c.held.room_cleanup]);
      if (c.held.room_provisioning) await sql(`INSERT INTO room_provisioning (call_id, kind, nonce, state, started_at) VALUES ($2, 'repair', $2, 'ambiguous', ${TIME(3)})`, [T, c.id, c.held.room_provisioning]);
      if (c.held.livekit_inbox) await sql(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid, received_at)
        VALUES ($2, 'participant_joined', 0, $2, 'RM_x', 'ident', 'PA_x', ${TIME(3)})`, [T, c.id, c.held.livekit_inbox]);
    }
  }
  for (const r of requests) await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
    VALUES ($2, $3, $4, 'new_here', $5, now() - interval '3000 hours', ${TIME(6)})`, [T, r.id, r.from.id, r.to.id, r.status, r.back]);
  for (const p of people) if (p.profile) await sql(`UPDATE accounts SET terms_version = NULL, declared_adult = false, age_assurance = 'declared',
    receive_calls = false, practice_requests = false, call_settings_revision = 1, profile_set = false, bio = '', interests = '{}',
    languages = '{}', email_confirmed_at = NULL, client_version = NULL, quiet_hours = NULL, profile_erased_at = now() WHERE id = $1`, [p.id]);
  await sql(`UPDATE erase_line SET line = ${TIME(2)}`, [T, line]);
}

/** From the README: ages as microseconds before T; a smaller age is a later time. */
function model({ line: lineBack, people, pairs, requests }) {
  const behind = lineBack < 24 * H, ahead = lineBack > 72 * H;
  const line = Math.min(lineBack, DAY48);
  const due = (back) => back !== null && back > line && back >= DAY48;
  const accountDue = (back) => back !== null && back - 672 * H >= Math.max(line - DAY48, 0);
  const ended = pairs.filter((f) => due(f.ended));
  const calls = ended.flatMap((f) => f.calls);
  const free = (c) => !c.use && !Object.keys(c.held).length;
  return { behind, ahead, chats: ended.filter((f) => f.chat).length, messages: ended.reduce((n, f) => n + f.messages, 0),
    requests: requests.filter((r) => due(r.back)).length, consentPairs: ended.filter((f) => f.consent !== "none").length,
    calls: calls.filter(free).length, participants: calls.filter(free).reduce((n, c) => n + c.people, 0), held: calls.filter((c) => !free(c)).length,
    waiting: calls.filter((c) => Object.values(c.held).some((t) => t >= H)).length,
    profiles: people.filter((p) => !p.profile && accountDue(p.gone)).length };
}

const count = async (what) => (await sql(`SELECT count(*)::int AS n FROM ${what}`))[0].n;
async function standing() {
  const out = { chats: await count("friendships WHERE chat_erased_at IS NULL"), messages: await count("messages"), requests: await count("friend_requests"),
    calls: await count("calls"), participants: await count("call_participants"), profiles: await count("accounts WHERE profile_erased_at IS NULL"),
    friendships: await count("friendships"), finished: await count("accounts WHERE erased_at IS NULL"), consentRows: 0 };
  for (const t of CONSENT) out.consentRows += await count(t);
  out.consentPairs = await count(`friendships f WHERE warmed_up_at IS NOT NULL OR ${CONSENT.map((t) => `EXISTS (SELECT 1 FROM ${t} x WHERE x.friendship_id = f.id)`).join(" OR ")}`);
  return out;
}
const minus = (a, b) => Object.fromEntries(Object.keys(a).map((k) => [k, a[k] - b[k]]));

async function dry(pool) {
  const lines = [];
  const code = await runEraseCommand(pool, ["dry-run"], (l) => lines.push(l), { erasing: "all" });
  const n = Object.fromEntries(lines.flatMap((line) => { const kind = /^kind=(\w+)/.exec(line)?.[1];
    return [...line.matchAll(/(\w+)=(\d+)(?= |$)/g)].map(([, name, value]) => [kind ? `${kind}.${name}` : name, Number(value)]); }));
  return { code, lines, first: lines[0], said: { chats: n.due_chats, messages: n.due_messages, requests: n["requests.rows"], consentPairs: n["consents.pairs"],
    consentRows: n["consents.rows"], calls: n["calls.calls"], participants: n["calls.participants"], profiles: n["profiles.accounts"] },
  held: n["calls.held"], waiting: n["calls.waiting_for_room"], bare: [n["friendships.rows"], n["friendships.after_the_others"]], done: [n["finished.accounts"], n["finished.after_the_others"]] };
}
async function turn(pool, count, budgetMs) {
  const era = Number((await sql("SELECT era FROM consent_era"))[0].era);
  const words = []; let clock = 0;
  const loop = createEraseLoop({ pool, mode: "all", consentEra: era, warn: (w) => words.push(w), now: () => clock, pause: async (ms) => { clock += ms; }, ...(budgetMs !== undefined && { budgetMs }) });
  for (let i = 0; i < count; i++) { await loop.tick(); clock += 60_000; }
  await loop.close();
  return [...new Set(words)];
}

it("says what the next turn does, at every border", async () => {
  let seed = SEED;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const wrong = [], tally = { behind: 0, ahead: 0, ordinary: 0, atBorder24: 0, atBorder72: 0 }, sum = {}, printed = [];
  const compare = (n, step, a, b, extra) => { for (const k of Object.keys(a)) if (a[k] !== b[k]) wrong.push({ n, step, k, a: a[k], b: b[k], ...extra }); };
  for (let n = 0; n < WORLDS; n++) {
    const w = draw(rnd);
    const [{ t: T }] = await sql(`SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS t`);
    await make(T, w);
    const pool = frozen(T), m = model(w), start = await standing();
    if (w.line === 24 * H) tally.atBorder24++;
    if (w.line === 72 * H) tally.atBorder72++;
    const one = await dry(pool);
    printed.push(...one.lines);
    compare(n, "dry-run changed", await standing(), start);
    const word = m.behind ? "clock_behind" : m.ahead ? "clock_ahead" : undefined;
    tally[m.behind ? "behind" : m.ahead ? "ahead" : "ordinary"]++;
    if (word) {
      if (one.first !== `status=erase_waits_for_clock reason=${word} now=nothing` || one.code !== 1) wrong.push({ n, step: "word", word, one: one.lines, code: one.code, line: w.line / H });
      const words = await turn(pool, 1);
      if (!words.includes("erase_waits_for_clock")) wrong.push({ n, step: "the loop did not wait", word, words });
      compare(n, "erased while waiting", await standing(), start);
      if (m.behind) {
        if (one.lines.length !== 1) wrong.push({ n, step: "counts while behind", lines: one.lines });
        if (await runEraseCommand(pool, ["go-on", "--yes"], () => undefined) !== 1) wrong.push({ n, step: "go-on was not refused" });
        await clean(); continue;
      }
      if (one.lines[1] !== "after_go_on:") wrong.push({ n, step: "after_go_on", lines: one.lines });
      if (await runEraseCommand(pool, ["go-on", "--yes"], () => undefined) !== 0) wrong.push({ n, step: "go-on refused" });
      const later = await dry(pool); // the same counts, now without the word
      if (later.code !== 0 || /status=/.test(later.first)) wrong.push({ n, step: "still waits after go-on", lines: later.lines });
      compare(n, "before and after go-on", one.said, later.said);
    } else if (one.code !== 0 || !/^due_chats=/.test(one.first)) wrong.push({ n, step: "a word without reason", lines: one.lines, line: w.line / H });
    // The model: what the README promises.
    for (const k of ["chats", "messages", "requests", "consentPairs", "calls", "participants", "profiles"]) if (one.said[k] !== m[k]) wrong.push({ n, step: "said/model", k, said: one.said[k], model: m[k] });
    if (one.held !== m.held || one.waiting !== m.waiting) wrong.push({ n, step: "held", said: [one.held, one.waiting], model: [m.held, m.waiting] });

    // A minute without time: each kind gets one step and the turn ends there. What went and what is then said make the first answer.
    const before = await standing();
    await turn(pool, 1, 0);
    const mid = await standing(), wentA = minus(before, mid), two = await dry(pool);
    for (const k of Object.keys(one.said)) if (wentA[k] + two.said[k] !== one.said[k]) wrong.push({ n, step: "in the middle", k, went: wentA[k], then: two.said[k], first: one.said[k] });
    const words = await turn(pool, 4);
    if (words.includes("erase_failed")) wrong.push({ n, step: "a step failed", words });
    const end = await standing(), went = minus(before, end);
    for (const k of Object.keys(one.said)) { sum[k] = (sum[k] ?? 0) + went[k]; if (went[k] !== one.said[k]) wrong.push({ n, step: "said/went", k, said: one.said[k], went: went[k], lines: one.lines }); }
    for (const [k, [now, later]] of [["friendships", one.bare], ["finished", one.done]]) {
      sum[k] = (sum[k] ?? 0) + went[k];
      if (went[k] < now || went[k] > now + later) wrong.push({ n, step: "range", k, now, later, went: went[k] });
    }
    const rest = await dry(pool);
    for (const [k, v] of Object.entries(rest.said)) if (v !== 0) wrong.push({ n, step: "left", k, v });
    if (rest.held !== m.held) wrong.push({ n, step: "held at the end", rest: rest.held, model: m.held });
    await clean();
  }
  console.log(JSON.stringify({ WORLDS, SEED, tally, sum, wrong: wrong.length }));
  const kinds = {}; for (const w of wrong) kinds[`${w.step}:${w.k ?? ""}`] = (kinds[`${w.step}:${w.k ?? ""}`] ?? 0) + 1;
  console.log("WRONG", JSON.stringify(kinds)); for (const w of wrong.slice(0, 5)) console.log(JSON.stringify(w));
  const odd = printed.filter((l) => /\b[nfcr]\d{2,}\b|TOP_SECRET/.test(l));
  console.log("lines printed", printed.length, "with an id", odd.length);
  expect(odd).toEqual([]);
  expect(wrong.length).toBe(0);
  expect(Math.min(...Object.values(tally), ...Object.values(sum))).toBeGreaterThan(0);
});

async function clean() {
  await sql("TRUNCATE accounts CASCADE");
  await sql("DELETE FROM livekit_inbox");
  await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
}
