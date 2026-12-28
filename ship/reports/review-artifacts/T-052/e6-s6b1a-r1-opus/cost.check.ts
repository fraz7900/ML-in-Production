// Question 7: what each question of a minute costs. 50,000 friendships, 20,000 accounts, 20,000 friend requests.
// @ts-nocheck
import { createEraseLoop } from "@erase/loop.js";
import { isolatedDatabase } from "@src/test-db.js";

const NAMES = ["late chats", "chats", "requests", "consents", "calls", "profiles", "bare", "last"];

it("7: cost of the lists", async () => {
  const suite = await isolatedDatabase();
  const sql = async (text, values = []) => (await suite.pool.query(text, values)).rows;
  try {
    await sql("UPDATE erase_line SET line = clock_timestamp() - interval '48 hours'");
    await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult) SELECT 'acct_' || lpad(g::text, 6, '0'), 'acct_' || g, current_date, true FROM generate_series(0, 19999) g`);
    await sql(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at)
      SELECT 'f_' || md5(g::text), least(x, y), greatest(x, y), now() - interval '900 hours', now() FROM (
        SELECT g, 'acct_' || lpad((g % 20000)::text, 6, '0') AS x, 'acct_' || lpad(((g % 20000 + 1 + g / 20000 * 7) % 20000)::text, 6, '0') AS y FROM generate_series(0, 49999) g) n`);
    await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) SELECT 'c_' || id, id, account_a, account_b, 'declined', now(), now() FROM friendships`);
    await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
      SELECT 'r_' || md5(g::text), 'acct_' || lpad(g::text, 6, '0'), 'acct_' || lpad(((g + 5) % 20000)::text, 6, '0'), 'new_here', 'declined', now(), now() + make_interval(mins => g) FROM generate_series(0, 19999) g`);
    const measure = async (title, mark) => {
      const asked = [];
      const pool = Object.create(suite.pool, { query: { value: async (text, values) => {
        asked.push([text, values]);
        return { rows: mark && /to_char/.test(text) ? [] : [], rowCount: 0 };
      } } });
      await createEraseLoop({ pool, mode: "all", consentEra: 1, warn: () => undefined }).tick();
      expect(asked).toHaveLength(NAMES.length);
      let total = 0;
      for (const [i, [text, values]] of asked.entries()) {
        const times = [];
        let plan;
        for (let run = 0; run < 5; run++) {
          plan = (await sql(`EXPLAIN (ANALYZE, BUFFERS) ${text}`, mark && values ? [mark.ended, mark.id, ...values.slice(-1)] : values)).map((r) => r["QUERY PLAN"]);
          const ms = (word) => Number(new RegExp(`${word} Time: ([\\d.]+)`).exec(plan.join("\n"))[1]);
          times.push(ms("Planning") + ms("Execution"));
        }
        times.sort((a, b) => a - b);
        total += times[2];
        const rows = /rows=(\d+)(?:\.\d+)? loops/.exec(plan[0])?.[1];
        const buffers = plan.find((line) => /Buffers/.test(line))?.trim();
        console.log(`7 ${title} | ${NAMES[i]} | median ${times[2].toFixed(1)} ms, worst ${times[4].toFixed(1)} | rows ${rows} | ${buffers}`);
        if (NAMES[i] === "requests" || times[2] > 60) console.log(plan.slice(0, 40).join("\n"));
      }
      console.log(`7 ${title} | together ${total.toFixed(1)} ms`);
    };
    await measure("nothing ended, never analysed");
    await sql("ANALYZE");
    await measure("nothing ended");
    // The state after a year: 10,000 pairs ended and erased but for the bare row, which stays between two living people.
    await sql(`UPDATE friendships SET removed_at = now() - interval '900 hours', chat_erased_at = now(), warmed_up_at = NULL WHERE id IN (SELECT id FROM friendships ORDER BY id LIMIT 10000)`);
    await sql("DELETE FROM calls c USING friendships f WHERE f.id = c.friendship_id AND f.chat_erased_at IS NOT NULL");
    await sql("ANALYZE");
    await measure("10,000 pairs erased, nothing due");
    await sql(`UPDATE friendships SET removed_at = now() - interval '55 hours' WHERE id IN (SELECT id FROM friendships WHERE removed_at IS NULL ORDER BY id LIMIT 5000)`);
    await sql(`UPDATE friend_requests SET expires_at = now() - interval '55 hours' - (expires_at - now()) / 1000 WHERE id IN (SELECT id FROM friend_requests ORDER BY id LIMIT 5000)`);
    await sql(`UPDATE accounts SET status = 'closed', line_id = gen_random_uuid(), closed_at = now() - interval '690 hours' WHERE id IN (SELECT id FROM accounts ORDER BY id LIMIT 5000)`);
    await measure("5,000 of each due, not analysed since");
    await sql("ANALYZE");
    await measure("5,000 of each due");
    await measure("5,000 of each due, with a mark", { ended: "2020-01-01T00:00:00.000000Z", id: "x" });
    await sql(`UPDATE accounts SET email_confirmed_at = NULL, client_version = NULL, quiet_hours = NULL, interests = '{}', languages = '{}',
      bio = '', age_assurance = 'declared', terms_version = NULL, declared_adult = false, receive_calls = false, practice_requests = false,
      call_settings_revision = 1, profile_set = false, profile_erased_at = now() WHERE closed_at IS NOT NULL`);
    await sql("ANALYZE");
    await measure("5,000 profiles erased, their pairs still there");
  } finally { await suite.close(); }
});
