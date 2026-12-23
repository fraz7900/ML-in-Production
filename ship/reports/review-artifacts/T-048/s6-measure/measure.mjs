// Times the first page of discovery before S4, after S4b and after S6, on 20,000 people, and checks that the line rule
// written as sets gives the same people as the per-person form it replaces. Run from services/backend:
//   node --experimental-transform-types --input-type=module < measure.mjs
import { registerHooks } from "node:module";
import pg from "pg";

registerHooks({ resolve(specifier, context, next) {
  const local = specifier.startsWith(".") && specifier.endsWith(".js") && context.parentURL?.includes("/backend/src/");
  return next(local ? `${specifier.slice(0, -3)}.ts` : specifier, context);
} });
const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/projects/yaarian/services/backend";
const { lineBlockedSql, shownSql, migrate } = await import(`file://${backend}/src/db.ts`);

const SCHEMA = "measure_t048_s6";
const url = new URL("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_t009_test"); // pragma: allowlist secret
const owner = new pg.Client({ connectionString: url.href });
await owner.connect();
await owner.query(`CREATE SCHEMA ${SCHEMA}`);
url.searchParams.set("options", `-c search_path=${SCHEMA}`);
const pool = new pg.Pool({ connectionString: url.href, max: 2 });

// The line rule as S4 wrote it, for the form "after S4b" and for the comparison.
const perPerson = `(EXISTS (
    SELECT 1 FROM accounts mine
    JOIN accounts old ON old.line_id = mine.line_id AND old.status = 'closed'
    JOIN blocks b ON (b.blocker = old.id AND b.target = accounts.id) OR (b.blocker = accounts.id AND b.target = old.id)
    WHERE mine.id = $1)
  AND NOT EXISTS (SELECT 1 FROM friendships f WHERE f.removed_at IS NULL
    AND ((f.account_a = $1 AND f.account_b = accounts.id) OR (f.account_a = accounts.id AND f.account_b = $1)))
  AND NOT EXISTS (SELECT 1 FROM friend_requests p WHERE p.status = 'pending' AND p.expires_at > statement_timestamp()
    AND NOT p.held
    AND ((p.sender = $1 AND p.recipient = accounts.id) OR (p.sender = accounts.id AND p.recipient = $1))))`;
const NO_BLOCK = `NOT EXISTS (SELECT 1 FROM blocks WHERE
  (blocker = $1 AND target = accounts.id) OR (blocker = accounts.id AND target = $1))`;
const rules = {
  "before S4": NO_BLOCK,
  "after S4b": `${NO_BLOCK} AND NOT ${perPerson}`,
  "after S6": `${NO_BLOCK} AND NOT ${lineBlockedSql("$1", "accounts.id")} AND ${shownSql("$1", "accounts.id")}`,
};
const discovery = (rule) => `SELECT id AS "accountId", handle, interests, languages FROM accounts
  WHERE id <> $1 AND status = 'active' AND declared_adult AND profile_set AND ${rule}
    AND ($2::text IS NULL OR id COLLATE "C" > $2)
    AND (cardinality($3::text[]) = 0 OR interests && $3)
    AND (cardinality($4::text[]) = 0 OR languages && $4)
  ORDER BY id COLLATE "C" LIMIT $5`;

const client = await (async () => {
  await migrate(pool);
  return pool.connect();
})();
const q = async (text, args = []) => (await client.query(text, args)).rows;
const person = (n) => `'acct_' || md5((${n})::text)`;
try {
  const PEOPLE = 20_000;
  await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, interests, languages, profile_set)
    SELECT ${person("n")}, 'p' || n, '2026-12-16', true, '{music}', '{en}', true FROM generate_series(1, ${PEOPLE}) n`);
  await q(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
    SELECT 'freq_' || n, ${person("n")}, ${person("n - 1")}, 'new_here', 'pending', now(), now() + interval '14 days'
    FROM generate_series(2, ${PEOPLE}) n`);
  await q(`INSERT INTO friendships (id, account_a, account_b, since)
    SELECT 'fshp_' || n, LEAST(a COLLATE "C", b), GREATEST(a COLLATE "C", b), now()
    FROM (SELECT n, ${person("n")} AS a, ${person("n - 2")} AS b FROM generate_series(3, ${PEOPLE}) n) x`);
  // The viewers: one with no closed account, one with 2 and one with 60; 20 others blocked each closed account. Each is
  // a friend of the first of those 20, and has a pending and a held request with the next two: the exceptions.
  for (const [name, closed] of [["none", 0], ["few", 2], ["lots", 60]]) {
    await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, interests, languages, profile_set, line_id)
      VALUES ('acct_${name}', '${name}', '2026-12-16', true, '{music}', '{en}', true, md5('${name}')::uuid)`);
    await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, line_id, closed_at)
      SELECT 'acct_${name}' || n, '${name}' || n, '2026-12-16', true, 'closed', md5('${name}')::uuid, now()
      FROM generate_series(1, ${closed}) n`);
    await q(`INSERT INTO blocks SELECT ${person("b")}, 'acct_${name}' || n
      FROM generate_series(1, ${closed}) n, generate_series(1, 20) b`);
    await q(`INSERT INTO friendships (id, account_a, account_b, since) SELECT 'fshp_${name}',
      LEAST(${person(1)} COLLATE "C", 'acct_${name}'), GREATEST(${person(1)} COLLATE "C", 'acct_${name}'), now()`);
    await q(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at, held)
      SELECT 'freq_${name}' || n, ${person("n")}, 'acct_${name}', 'new_here', 'pending', now(),
        now() + interval '14 days', n = 3 FROM generate_series(2, 3) n`);
  }
  // Everybody has a sign-in but every twentieth.
  await q(`INSERT INTO sessions SELECT md5(id) || md5(handle), id, now() + interval '365 days'
    FROM accounts WHERE status = 'active' AND (abs(hashtext(id)) % 20) <> 0`);
  for (const table of ["accounts", "sessions", "blocks", "friendships", "friend_requests"]) await q(`ANALYZE ${table}`);

  // Same people, whole lists: per person against sets.
  for (const viewer of ["acct_none", "acct_few", "acct_lots"]) {
    const all = async (rule) => (await q(discovery(rule), [viewer, null, [], [], 100_000])).map((row) => row.accountId);
    const [old, sets] = [await all(`${NO_BLOCK} AND NOT ${perPerson}`),
      await all(`${NO_BLOCK} AND NOT ${lineBlockedSql("$1", "accounts.id")}`)];
    console.log(`line rule, ${viewer}: ${old.length} people per person, ${sets.length} with sets, ${
      old.join() === sets.join() ? "the same" : "DIFFERENT"}`);
  }

  if (process.env.VARIANTS) {
    const signInSet = shownSql("$1", "accounts.id").replace(/EXISTS \([\s\S]*?statement_timestamp\(\)\)/,
      "accounts.id IN (SELECT s.account_id FROM sessions s WHERE s.expires_at > statement_timestamp())");
    const variants = {
      "before S4": rules["before S4"],
      "new line rule only": `${NO_BLOCK} AND NOT ${lineBlockedSql("$1", "accounts.id")}`,
      "after S6": rules["after S6"],
      "S6, sign-in as a set": `${NO_BLOCK} AND NOT ${lineBlockedSql("$1", "accounts.id")} AND ${signInSet}`,
    };
    for (const viewer of ["acct_none", "acct_few", "acct_lots"]) {
      for (const [form, rule] of Object.entries(variants)) {
        const runs = [];
        for (let run = 0; run < 15; run++) {
          const started = performance.now();
          await q(discovery(rule), [viewer, null, [], [], 51]);
          runs.push(performance.now() - started);
        }
        runs.sort((a, b) => a - b);
        const plan = (await q(`EXPLAIN ${discovery(rule)}`, [viewer, null, [], [], 51])).map((row) => row["QUERY PLAN"]);
        console.log(`${viewer}, ${form}: min ${runs[0].toFixed(1)}, median ${runs[7].toFixed(1)} ms, estimated cost ${
          plan[0].match(/\.\.([\d.]+)/)[1]}, ${plan.some((line) => line.includes("JIT")) ? "JIT" : "no JIT"}`);
        if (viewer === "acct_few" && form === "before S4") console.log(plan.join("\n"));
      }
    }
    // One person, as the profile read asks: does the sign-in use its index?
    for (const [form, rule] of Object.entries(variants)) {
      const one = `SELECT id FROM accounts WHERE id = $2 AND id <> $1 AND status = 'active' AND ${rule}`;
      const plan = (await q(`EXPLAIN (ANALYZE) ${one}`, ["acct_few", `acct_lots`])).map((row) => row["QUERY PLAN"]);
      console.log(`one person, ${form}: ${plan.filter((line) => /sessions|Execution/.test(line)).join(" / ")}`);
    }
  } else for (const jit of ["on", "off"]) {
    await q(`SET jit = ${jit}`);
    for (const viewer of ["acct_none", "acct_few", "acct_lots"]) {
      for (const interests of [[], ["chess"]]) {
        const times = [];
        for (const [form, rule] of Object.entries(rules)) {
          const runs = [];
          for (let run = 0; run < 5; run++) {
            const started = performance.now();
            await q(discovery(rule), [viewer, null, interests, [], 51]);
            runs.push(performance.now() - started);
          }
          times.push(`${form} ${runs.sort((a, b) => a - b)[2].toFixed(1)}`);
        }
        console.log(`jit ${jit}, ${viewer}, ${interests.length ? "no hits   " : "first page"}: ${times.join(" | ")} ms`);
      }
    }
  }
  await q("SET jit = on");
  for (const interests of [[], ["chess"]]) {
    console.log(`--- plan, after S6, ${interests.length ? "no hits" : "first page"}`);
    for (const row of await q(`EXPLAIN (ANALYZE) ${discovery(rules["after S6"])}`, ["acct_few", null, interests, [], 51])) {
      const line = row["QUERY PLAN"];
      if (/sessions|SubPlan|Execution|JIT|Seq Scan on accounts|Index Scan using accounts|loops=1\)?$|Limit/.test(line)) console.log(line);
    }
  }
} finally {
  client.release();
  await pool.end();
  await owner.query(`DROP SCHEMA ${SCHEMA} CASCADE`);
  await owner.end();
}
