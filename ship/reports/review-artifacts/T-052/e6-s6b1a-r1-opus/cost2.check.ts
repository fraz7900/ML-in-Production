// Question 7 again, as the server runs it: jit=off (createAppPool sets it; the test URL's own `options` had replaced it).
// Whole idle minutes of the modes `chats` and `all` by the clock, and each question by EXPLAIN (ANALYZE, BUFFERS).
// @ts-nocheck
import { eraseChatStep } from "@erase/chat-step.js";
import { dueForChatEraseSql, endableFriendshipSql, endedForGoodAtSql } from "@erase/ended.js";
import { createEraseLoop } from "@erase/loop.js";
import { createAppPool } from "@src/app.js";
import { isolatedDatabase } from "@src/test-db.js";

const NAMES = ["late chats", "chats", "requests", "consents", "calls", "profiles", "bare", "last"];
const middle = (times) => [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)];

it("7: cost with jit off", async () => {
  const suite = await isolatedDatabase();
  const url = new URL(suite.config.DATABASE_URL);
  url.searchParams.set("options", `${url.searchParams.get("options")} -c jit=off`);
  const pool = createAppPool(url.href);
  // Loading the data may take longer than the server's 12 s; the measured pool above keeps its settings.
  const loader = new pool.constructor({ connectionString: url.href });
  const load = async (text) => { const from = performance.now(); await loader.query(text); console.log(`7 load ${(performance.now() - from).toFixed(0)} ms: ${text.slice(0, 40)}`); };
  const sql = async (text, values = []) => (await pool.query(text, values)).rows;
  try {
    expect((await sql("SHOW jit"))[0].jit).toBe("off");
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
    await load(`INSERT INTO accounts (id, handle, terms_version, declared_adult) SELECT 'acct_' || lpad(g::text, 6, '0'), 'acct_' || g, current_date, true FROM generate_series(0, 19999) g`);
    await load("ANALYZE accounts");
    await load(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at)
      SELECT 'f_' || md5(g::text), least(x, y), greatest(x, y), now() - interval '900 hours', now() FROM (
        SELECT g, 'acct_' || lpad((g % 20000)::text, 6, '0') AS x, 'acct_' || lpad(((g % 20000 + 1 + g / 20000 * 7) % 20000)::text, 6, '0') AS y FROM generate_series(0, 49999) g) n`);
    await load("ANALYZE friendships");
    await load(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) SELECT 'c_' || id, id, account_a, account_b, 'declined', now(), now() FROM friendships`);
    await load(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
      SELECT 'r_' || md5(g::text), 'acct_' || lpad(g::text, 6, '0'), 'acct_' || lpad(((g + 5) % 20000)::text, 6, '0'), 'new_here', 'declined', now(), now() + make_interval(mins => g) FROM generate_series(0, 19999) g`);
    await sql("ANALYZE");
    const { era } = (await sql("SELECT era FROM consent_era"))[0];

    const minutes = async (title) => {
      for (const mode of ["chats", "all"] as const) {
        const loop = createEraseLoop({ pool, mode, consentEra: Number(era), warn: () => undefined });
        const times = [];
        for (let i = 0; i < 7; i++) { const from = performance.now(); await loop.tick(); times.push(performance.now() - from); }
        console.log(`7 ${title} | whole minute, mode ${mode} | median ${middle(times).toFixed(0)} ms, all ${times.map((t) => t.toFixed(0))}`);
      }
    };
    const measure = async (title, mark) => {
      const asked = [];
      const listening = Object.create(pool, { query: { value: async (text, values = []) => { asked.push([text, values]); return { rows: [], rowCount: 0 }; } } });
      await createEraseLoop({ pool: listening, mode: "all", consentEra: 1, warn: () => undefined }).tick();
      expect(asked).toHaveLength(NAMES.length);
      const narrowed = `SELECT f.id FROM friendships f WHERE ${endableFriendshipSql("f")} AND f.chat_erased_at IS NULL AND ${dueForChatEraseSql("f")} ORDER BY ${endedForGoodAtSql("f")}, f.id LIMIT 500`;
      let together = 0, added = 0;
      for (const [i, [text, given]] of [...asked, [narrowed, []]].entries()) {
        const values = mark && given.length === 3 ? [mark.ended, mark.id, given[2]] : given;
        const times = []; let plan;
        for (let run = 0; run < 5; run++) {
          plan = (await sql(`EXPLAIN (ANALYZE, BUFFERS) ${text}`, values)).map((r) => r["QUERY PLAN"]);
          const ms = (word) => Number(new RegExp(`${word} Time: ([\\d.]+)`).exec(plan.join("\n"))[1]);
          times.push(ms("Planning") + ms("Execution"));
        }
        const name = NAMES[i] ?? "(chats, if it were narrowed too)";
        if (i < NAMES.length) together += middle(times);
        if (i >= 2 && i < NAMES.length) added += middle(times);
        console.log(`7 ${title} | ${name} | median ${middle(times).toFixed(1)} ms, worst ${Math.max(...times).toFixed(1)} | rows ${/rows=(\d+)(?:\.\d+)? loops/.exec(plan[0])?.[1]} | ${plan.find((line) => /Buffers/.test(line))?.trim()}`);
      }
      console.log(`7 ${title} | together ${together.toFixed(1)} ms, of it the six new questions ${added.toFixed(1)}`);
    };
    await measure("nothing ended");
    await minutes("nothing ended");
    // After a year: 10,000 pairs ended and erased but for the bare row, which stays between two living people.
    await sql(`UPDATE friendships SET removed_at = now() - interval '900 hours', chat_erased_at = now(), warmed_up_at = NULL,
      consent_generation_a = 0, consent_generation_b = 0, consent_write_stamp_a = 0, consent_write_stamp_b = 0,
      consent_confirmed_revision_a = NULL, consent_confirmed_revision_b = NULL, consent_confirmed_value_a = NULL, consent_confirmed_value_b = NULL
      WHERE id IN (SELECT id FROM friendships ORDER BY id LIMIT 10000)`);
    for (const table of ["consent_ops", "consent_writers", "consent_owners", "consents", "pair_notice", "calls"]) {
      await sql(`DELETE FROM ${table} t USING friendships f WHERE f.id = t.friendship_id AND f.chat_erased_at IS NOT NULL`);
    }
    await sql("ANALYZE");
    await measure("10,000 pairs erased");
    await minutes("10,000 pairs erased");
    await sql(`UPDATE friendships SET removed_at = now() - interval '55 hours' WHERE id IN (SELECT id FROM friendships WHERE removed_at IS NULL ORDER BY id LIMIT 5000)`);
    await sql(`UPDATE friend_requests SET expires_at = now() - interval '55 hours' - (expires_at - now()) / 1000 WHERE id IN (SELECT id FROM friend_requests ORDER BY id LIMIT 5000)`);
    await sql(`UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(), closed_at = now() - interval '690 hours' WHERE id IN (SELECT id FROM accounts ORDER BY id LIMIT 5000)`);
    await measure("5,000 of each due, not analysed");
    await sql("ANALYZE");
    await measure("5,000 of each due");
    await measure("5,000 of each due, with a mark", { ended: "2020-01-01T00:00:00.000000Z", id: "x" });
    await sql(`UPDATE accounts SET email_confirmed_at = NULL, client_version = NULL, quiet_hours = NULL, interests = '{}', languages = '{}',
      bio = '', age_assurance = 'declared', terms_version = NULL, declared_adult = false, receive_calls = false, practice_requests = false,
      call_settings_revision = 1, profile_set = false, profile_erased_at = now() WHERE closed_at IS NOT NULL`);
    await sql("ANALYZE");
    await measure("5,000 profiles erased, pairs still there");
  } finally { await loader.end(); await pool.end(); await suite.close(); }
});
