// What the checks of the S6b1b review share: a database of their own schema, and rows made by hand.
// @ts-nocheck
import { eraseChatStep } from "@erase/chat-step.js";
import { eraseConsentStep } from "@erase/consent-step.js";
import { createEraseLoop } from "@erase/loop.js";
import { lastStepWorld } from "@erase/test-last-step.js";

export const LATE = "erase_late", ROOM = "erase_waits_for_room";
const HOLD = {
  room_cleanup: "INSERT INTO room_cleanup (call_id, created_at) VALUES ($1, now() - make_interval(mins => $2::int))",
  room_provisioning: `INSERT INTO room_provisioning (call_id, kind, nonce, state, started_at)
    VALUES ($1, 'repair', $1, 'ambiguous', now() - make_interval(mins => $2::int))`,
  livekit_inbox: `INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid, received_at)
    VALUES ($1, 'participant_joined', 0, $1, 'RM_x', 'ident', 'PA_x', now() - make_interval(mins => $2::int))`,
};
export const TABLES = Object.keys(HOLD);

export function makeKit() {
  const world = lastStepWorld({ chat: eraseChatStep, consent: eraseConsentStep });
  const { sql, tapped } = world;
  const clean = async () => {
    await sql("TRUNCATE accounts CASCADE");
    await sql("DELETE FROM livekit_inbox");
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
  };
  afterEach(clean);

  async function loopOn(pool, extra = {}) {
    const era = Number((await sql("SELECT era FROM consent_era"))[0].era);
    const words = []; let clock = 0;
    const made = createEraseLoop({ pool, mode: "all", consentEra: era, warn: (w) => words.push(w), now: () => clock,
      pause: async (ms) => { clock += ms; }, ...extra });
    return { made, words, minute: async () => { words.length = 0; await made.tick(); clock += 60_000; return [...new Set(words)].sort(); } };
  }
  async function person(id, state, hours) {
    await sql("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $1, current_date, true)", [id]);
    if (state === "barred" || state === "asked") await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [id]);
    if (state === "closed") await sql(`UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(),
      closed_at = now() - make_interval(hours => $2::int) WHERE id = $1`, [id, hours]);
    if (state === "asked") await sql(`INSERT INTO account_erasures (account_id, asked_at, due_at)
      SELECT $1, now() - make_interval(hours => $2::int), now()`, [id, hours]);
  }
  let made = 0;
  async function pair(p) {
    await person(`${p.tag}_a`, p.a?.[0], p.a?.[1]);
    await person(`${p.tag}_b`, p.b?.[0], p.b?.[1]);
    await sql(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at, chat_erased_at)
      VALUES ($1, $2, $3, now() - interval '2000 hours', CASE WHEN $4 THEN now() END,
        now() - make_interval(hours => $5::int), CASE WHEN $6 THEN now() END)`,
    [`f_${p.tag}`, `${p.tag}_a`, `${p.tag}_b`, p.consent ?? false, p.removed ?? null, p.chatErased ?? true]);
    // A new friendship gets its consent owners and its notice row by triggers: work of the consent step too.
    if (!p.consent) for (const table of ["pair_notice", "consent_owners"]) await sql(`DELETE FROM ${table} WHERE friendship_id = $1`, [`f_${p.tag}`]);
    for (const [i, call] of (p.calls ?? []).entries()) {
      const id = `c_${p.tag}_${i}_${++made}`; // a call id is never used twice
      await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
        VALUES ($1, $2, $3, $4, $5, now(), now())`, [id, `f_${p.tag}`, `${p.tag}_a`, `${p.tag}_b`, call.state ?? "ended"]);
      for (const [table, minutes] of Object.entries(call.held ?? {})) await sql(HOLD[table], [id, minutes]);
    }
  }
  const request = (id, tag, hours, status = "declined") => sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
    VALUES ($1, $2, $3, 'new_here', $4, now() - interval '2000 hours', now() - make_interval(hours => $5::int))`, [id, `${tag}_a`, `${tag}_b`, status, hours]);
  return { world, sql, tapped, clean, loopOn, person, pair, request };
}
