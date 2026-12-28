// Shared by the checks of this review: random worlds made by hand in SQL, and a model of them written in JavaScript from
// the words of the README and the design, not from the reviewed SQL.
// @ts-nocheck
import { eraseChatStep } from "@erase/chat-step.js";
import { eraseConsentStep } from "@erase/consent-step.js";
import { createEraseLoop } from "@erase/loop.js";
import { runEraseCommand } from "@erase/main.js";
import { lastStepWorld } from "@erase/test-last-step.js";

const HOLD = {
  room_cleanup: "INSERT INTO room_cleanup (call_id, created_at) VALUES ($1, now() - make_interval(mins => $2::int))",
  room_provisioning: `INSERT INTO room_provisioning (call_id, kind, nonce, state, started_at)
    VALUES ($1, 'repair', $1, 'ambiguous', now() - make_interval(mins => $2::int))`,
  livekit_inbox: `INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid, received_at)
    VALUES ($1, 'participant_joined', 0, $1, 'RM_x', 'ident', 'PA_x', now() - make_interval(mins => $2::int))`,
};
export const HOLDS = Object.keys(HOLD);
const OVER = ["ended", "declined", "expired", "cancelled"];
const HOURS = [10, 47, 49, 55, 59, 61, 71, 90, 110, 300, 600, 671, 673, 695, 697, 719, 721, 800];

export function makeKit() {
  const world = lastStepWorld({ chat: eraseChatStep, consent: eraseConsentStep });
  const { sql, tapped } = world;
  const clean = async () => {
    await sql("TRUNCATE accounts CASCADE");
    await sql("DELETE FROM livekit_inbox");
    await sql(`INSERT INTO erase_line (id, line) VALUES (1, clock_timestamp() - interval '48 hours')
      ON CONFLICT (id) DO UPDATE SET line = excluded.line`);
  };
  afterEach(clean);
  let made = 0;

  /** Draws a world. `heldAges`: the minutes for which room work may have stood. */
  function draw(rnd, { heldAges = [70, 5000], live = false, lines = [48, 48, 60, 100, 900, 10] } = {}) {
    const pick = (list) => list[Math.floor(rnd() * list.length)];
    const lineAt = pick(lines);
    const people = Array.from({ length: 2 + Math.floor(rnd() * 4) }, (_, i) => {
      const state = pick(["open", "open", "barred", "closed", "asked", "asked"]);
      const hours = pick(HOURS);
      const gone = state === "closed" || state === "asked" ? hours : null;
      const profile = gone !== null && gone >= 672 && rnd() < 0.5;
      return { id: `n${String(++made).padStart(7, "0")}`, // sorted as made: friendships want account_a < account_b
 state, hours, gone, profile, hash: gone !== null && state === "asked" && rnd() < 0.3 };
    });
    const pairs = [];
    let anyLive = false;
    for (let i = 0; i < people.length; i++) for (let j = i + 1; j < people.length; j++) {
      if (rnd() < 0.35) continue;
      const a = people[i], b = people[j], removed = rnd() < 0.4 ? pick(HOURS) : null;
      const ends = [removed, a.gone, b.gone].filter((h) => h !== null);
      const ended = ends.length ? Math.max(...ends) : null;
      const chat = !(ended !== null && ended >= 48 && rnd() < 0.6);
      const calls = Array.from({ length: Math.floor(rnd() * 3) }, () => {
        const held = {};
        if (rnd() < 0.35) held[pick(HOLDS)] = pick(heldAges);
        if (rnd() < 0.1) held[pick(HOLDS)] = pick(heldAges);
        const inUse = live && !anyLive && rnd() < 0.2; // a person has one live call at most: here one in a world
        anyLive ||= inUse;
        return { id: `c${++made}`, state: inUse ? pick(["ringing", "accepted"]) : pick(OVER), held, people: Math.floor(rnd() * 3) };
      });
      pairs.push({ id: `f${++made}`, a, b, removed, ended, chat, messages: chat ? Math.floor(rnd() * 4) : 0,
        consent: rnd() < 0.5, calls });
    }
    const requests = people.length > 1 ? Array.from({ length: Math.floor(rnd() * 4) }, () => ({ id: `r${++made}`, hours: pick(HOURS),
      from: people[0], to: people[1 + Math.floor(rnd() * (people.length - 1))], status: pick(["declined", "expired", "accepted"]) })) : [];
    return { lineAt, people, pairs, requests };
  }

  async function make({ lineAt, people, pairs, requests }) {
    for (const p of people) {
      await sql("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $1, current_date, true)", [p.id]);
      if (p.state === "barred" || p.state === "asked") await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [p.id]);
      if (p.state === "closed") await sql(`UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(),
        closed_at = now() - make_interval(hours => $2::int) WHERE id = $1`, [p.id, p.hours]);
      if (p.state === "asked") await sql(`INSERT INTO account_erasures (account_id, asked_at, due_at)
        SELECT $1, now() - make_interval(hours => $2::int), now()`, [p.id, p.hours]);
    }
    for (const f of pairs) {
      await sql(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at, chat_erased_at)
        VALUES ($1, $2, $3, now() - interval '2000 hours', CASE WHEN $4 THEN now() END, now() - make_interval(hours => $5::int),
          CASE WHEN $6 THEN NULL ELSE now() END)`, [f.id, f.a.id, f.b.id, f.consent, f.removed, f.chat]);
      if (!f.consent) for (const table of ["pair_notice", "consent_owners"]) await sql(`DELETE FROM ${table} WHERE friendship_id = $1`, [f.id]);
      if (f.consent) { // all five tables of the consents, by the pair's number so that the drawn worlds stay the same
        const many = Number(f.id.slice(1)) % 4;
        if (many > 0) await sql("INSERT INTO consents (friendship_id, account_id) VALUES ($1, $2)", [f.id, f.a.id]);
        await sql(`INSERT INTO consent_writers (friendship_id, account_id, writer) SELECT $1, $2, gen_random_uuid() FROM generate_series(1, $3::int)`, [f.id, f.b.id, many]);
        await sql(`INSERT INTO consent_ops (friendship_id, account_id, writer, op) SELECT friendship_id, account_id, writer, gen_random_uuid()
          FROM consent_writers, generate_series(1, 2) WHERE friendship_id = $1`, [f.id]);
      }
      for (let m = 0; m < f.messages; m++) await sql("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1, $2, $3, 'TOP_SECRET', now())",
        [`m${++made}`, f.id, f.a.id]);
      for (const c of f.calls) {
        await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
          VALUES ($1, $2, $3, $4, $5, now(), now())`, [c.id, f.id, f.a.id, f.b.id, c.state]);
        for (const who of [f.a, f.b].slice(0, c.people)) await sql("INSERT INTO call_participants (call_id, account_id, identity) VALUES ($1, $2, $3)",
          [c.id, who.id, `i${++made}`]);
        for (const [table, minutes] of Object.entries(c.held)) await sql(HOLD[table], [c.id, minutes]);
      }
    }
    for (const r of requests) await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
      VALUES ($1, $2, $3, 'new_here', $4, now() - interval '2000 hours', now() - make_interval(hours => $5::int))`,
    [r.id, r.from.id, r.to.id, r.status, r.hours]);
    // Emptied as the profile step does it.
    for (const p of people) if (p.profile) await sql(`UPDATE accounts SET terms_version = NULL, declared_adult = false, age_assurance = 'declared',
      receive_calls = false, practice_requests = false, call_settings_revision = 1, profile_set = false, bio = '', interests = '{}',
      languages = '{}', email_confirmed_at = NULL, client_version = NULL, quiet_hours = NULL, profile_erased_at = now() WHERE id = $1`, [p.id]);
    await sql("UPDATE erase_line SET line = now() - make_interval(hours => $1::int)", [lineAt]);
  }

  /** What the words of the README say about this world. */
  function model({ lineAt, people, pairs, requests }, { counted = false } = {}) {
    const line = counted ? Math.min(lineAt, 48) : lineAt;
    const isDue = (h) => h !== null && h >= 48 && h > line, isLate = (h) => h !== null && h >= 60;
    const top = (list) => list.length ? Math.max(...list) : null;
    const kind = (items, due, late) => ({ due: items.filter(due).length, late: items.filter(late).length,
      oldest: top(items.filter((x) => due(x) || late(x)).map((x) => x.h)) });
    const calls = pairs.flatMap((f) => f.calls.map((c) => ({ ...c, h: f.ended })));
    const free = (c) => !Object.keys(c.held).length;
    const gone = people.filter((p) => p.gone !== null).map((p) => ({ ...p, h: p.gone }));
    const accountDue = (p) => p.h >= 672 && p.h > line + 624;
    const bareNow = pairs.filter((f) => (f.a.profile || f.b.profile) && !f.chat && !f.consent && !f.calls.length);
    return {
      chats: kind(pairs.filter((f) => f.chat).map((f) => ({ ...f, h: f.ended })), (f) => isDue(f.h), (f) => isLate(f.h)),
      requests: kind(requests.map((r) => ({ ...r, h: r.hours })), (r) => isDue(r.h), (r) => isLate(r.h)),
      consents: kind(pairs.filter((f) => f.consent).map((f) => ({ ...f, h: f.ended })), (f) => isDue(f.h), (f) => isLate(f.h)),
      // F-T-052-1820: only a call that is over is excused by its room.
      calls: kind(calls, (c) => isDue(c.h), (c) => isLate(c.h) && (!OVER.includes(c.state) || free(c))),
      liveHeldLate: calls.filter((c) => isLate(c.h) && !OVER.includes(c.state) && !free(c)).length,
      waiting: calls.filter((c) => isDue(c.h) && Object.values(c.held).some((m) => m >= 60)).length,
      profiles: kind(gone.filter((p) => !p.profile), accountDue, () => false),
      friendships: bareNow.length,
      accounts: kind(gone, accountDue, (p) => p.h >= 696),
      gone,
    };
  }

  async function erase(command, options = {}, pool = world.pool) {
    const lines = [];
    const code = await runEraseCommand(pool, [command], (line) => lines.push(line), options);
    return { code, lines };
  }
  async function minutes(count) {
    const era = Number((await sql("SELECT era FROM consent_era"))[0].era);
    const words = []; let clock = 0;
    const loop = createEraseLoop({ pool: world.pool, mode: "all", consentEra: era, warn: (w) => words.push(w), now: () => clock,
      pause: async (ms) => { clock += ms; } });
    for (let i = 0; i < count; i++) { await loop.tick(); clock += 60_000; }
    await loop.close();
    return words;
  }
  const TABLES = async () => (await sql(`SELECT table_name AS t FROM information_schema.tables
    WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' ORDER BY 1`)).map((r) => r.t);
  /** The rows of every table, whichever it is, and the stamps. */
  async function standing() {
    const counts = {};
    for (const t of await TABLES()) counts[t] = (await sql(`SELECT count(*)::int AS n FROM ${t}`))[0].n;
    counts.chats_left = (await sql("SELECT count(*)::int AS n FROM friendships WHERE chat_erased_at IS NULL"))[0].n;
    counts.profiles_left = (await sql("SELECT count(*)::int AS n FROM accounts WHERE profile_erased_at IS NULL"))[0].n;
    counts.unfinished = (await sql("SELECT count(*)::int AS n FROM accounts WHERE erased_at IS NULL"))[0].n;
    return counts;
  }
  const numbers = (lines) => Object.fromEntries(lines.flatMap((line) => {
    const kind = /^kind=(\w+)/.exec(line)?.[1];
    return [...line.matchAll(/(\w+)=(\d+)(?= |$)/g)].map(([, name, value]) => [kind ? `${kind}.${name}` : name, Number(value)]);
  }));
  const random = (start) => { let seed = start; return () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; }; };
  return { world, sql, tapped, clean, draw, make, model, erase, minutes, standing, numbers, random };
}
