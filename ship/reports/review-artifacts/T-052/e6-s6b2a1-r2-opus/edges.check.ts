// Questions 2 and 3: every state of a call with every room work, alone and two of one pair, in `check` and in the loop's words;
// and every age and count of a report against the one time it prints, while each table in turn is locked.
// @ts-nocheck
import { makeKit } from "./kit.ts";

const { world, sql, erase, minutes, clean, tapped } = makeKit();
const HOLD = {
  none: null,
  room_cleanup: "INSERT INTO room_cleanup (call_id, created_at) VALUES ($1, now() - interval '5 minutes')",
  room_provisioning: `INSERT INTO room_provisioning (call_id, kind, nonce, state, started_at) VALUES ($1, 'repair', $1, 'ambiguous', now() - interval '5 minutes')`,
  pending_inbox: `INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid, received_at)
    VALUES ($1, 'participant_joined', 0, $1, 'RM_x', 'ident', 'PA_x', now() - interval '5 minutes')`,
};
const OVER = ["declined", "cancelled", "ended", "expired"], LIVE = ["ringing", "accepted"];
let made = 0;
async function pair(hours) {
  const n = ++made, id = `f${n}`;
  for (const side of ["a", "b"]) await sql("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $1, current_date, true)", [`z${n}${side}`]);
  await sql(`INSERT INTO friendships (id, account_a, account_b, since, removed_at, chat_erased_at) VALUES ($1, $2, $3, now() - interval '2000 hours',
    now() - make_interval(hours => $4::int), now())`, [id, `z${n}a`, `z${n}b`, hours]);
  for (const table of ["pair_notice", "consent_owners"]) await sql(`DELETE FROM ${table} WHERE friendship_id = $1`, [id]);
  await sql("UPDATE friendships SET warmed_up_at = NULL WHERE id = $1", [id]);
  await world.STEPS.consent(id);
  return { id, a: `z${n}a`, b: `z${n}b` };
}
async function call(f, state, held) {
  const id = `edge${++made}`;
  await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
    VALUES ($1, $2, $3, $4, $5, now(), now(), CASE WHEN $5 IN ('accepted', 'ended') THEN now() END)`, [id, f.id, f.a, f.b, state]);
  if (HOLD[held]) await sql(HOLD[held], [id]);
}
async function answers() {
  const said = await erase("check", { erasing: "all" });
  const lines = said.lines.join("\n");
  const late = Number(/kind=calls due=\d+ late=(\d+)/.exec(lines)[1]);
  expect(lines, "nothing but calls is late").toMatch(/kind=consents due=0 late=0/);
  return { late, code: said.code, word: (await minutes(1)).includes("erase_late") };
}

it("one call of every state with every room work", async () => {
  const wrong = []; let n = 0;
  for (const state of [...OVER, ...LIVE]) for (const held of Object.keys(HOLD)) {
    await call(await pair(100), state, held);
    const want = LIVE.includes(state) || held === "none" ? 1 : 0;
    const got = await answers(); n++;
    if (got.late !== want || got.code !== want || got.word !== Boolean(want)) wrong.push({ state, held, want, ...got });
    await clean();
  }
  console.log("single calls", n, "wrong", JSON.stringify(wrong));
  expect(wrong).toEqual([]);
});

it("two calls of one pair, and of two pairs", async () => {
  const wrong = []; let n = 0;
  const kinds = [["ended", "none"], ["ended", "room_cleanup"], ["declined", "pending_inbox"], ["accepted", "none"], ["accepted", "room_provisioning"]];
  const lateOne = ([state, held]) => LIVE.includes(state) || held === "none" ? 1 : 0;
  for (const same of [true, false]) for (let i = 0; i < kinds.length; i++) for (let j = i; j < kinds.length; j++) {
    if (same && i >= 3) continue; // two people have one live call at most
    const first = await pair(100), second = same ? first : await pair(100);
    await call(first, ...kinds[i]); await call(second, ...kinds[j]);
    const want = lateOne(kinds[i]) + lateOne(kinds[j]), got = await answers(); n++;
    if (got.late !== want || got.word !== want > 0 || got.code !== (want ? 1 : 0)) wrong.push({ same, a: kinds[i], b: kinds[j], want, ...got });
    await clean();
  }
  console.log("two calls", n, "wrong", JSON.stringify(wrong));
  expect(wrong).toEqual([]);
});

it("says every age as of the clock it prints, whichever table it waited for", async () => {
  const ages = async (lockTable) => {
    const f = await pair(100);
    await sql("UPDATE friendships SET chat_erased_at = NULL WHERE id = $1", [f.id]);
    await call(f, "ended", "none");
    await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
      SELECT 'r' || $1, account_a, account_b, 'new_here', 'declined', now() - interval '2000 hours', now() - interval '100 hours' FROM friendships WHERE id = $1`, [f.id]);
    const ended = (await sql("SELECT removed_at AS at FROM friendships WHERE id = $1", [f.id]))[0].at;
    const holder = await world.pool.connect(), texts = [];
    let said, sentAt;
    try {
      await holder.query("BEGIN"); await holder.query(`LOCK TABLE ${lockTable} IN ACCESS EXCLUSIVE MODE`);
      const running = erase("check", {}, tapped((text, run) => { texts.push(text); sentAt ??= Date.now(); return run(); }));
      await new Promise((r) => setTimeout(r, 1_500));
      await holder.query("ROLLBACK");
      said = await running;
    } finally { holder.release(); }
    const clock = Date.parse(/clock=(\S+)/.exec(said.lines[0])[1]);
    const timed = texts.filter((t) => /clock_timestamp|statement_timestamp|transaction_timestamp|now\(\)|current_|localtime/i.test(t));
    await clean();
    return { lockTable, statements: texts.length, timed: timed.length, foreign: timed.filter((t) => /clock_timestamp|transaction_timestamp|\bnow\(\)|localtime|current_(date|time)/i.test(t)).length,
      hours: ((clock - ended) / 3_600_000).toFixed(1), oldest: said.lines.map((l) => /oldest_hours=([\d.]+)/.exec(l)?.[1]).filter(Boolean) };
  };
  for (const table of ["friend_requests", "calls", "account_erasures", "erase_line"]) {
    const got = await ages(table);
    console.log(JSON.stringify(got));
    expect([got.timed, got.foreign]).toEqual([1, 0]);
    expect(new Set(got.oldest)).toEqual(new Set([got.hours]));
  }
});
