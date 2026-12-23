// Decides between the two forms of the sign-in condition, on the same 20,000 people as measure.mjs. Run from
// services/backend: node --experimental-transform-types --input-type=module < decide.mjs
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

const NO_BLOCK = `NOT EXISTS (SELECT 1 FROM blocks WHERE
  (blocker = $1 AND target = accounts.id) OR (blocker = accounts.id AND target = $1))`;
const exists = shownSql("$1", "accounts.id");
const asSet = exists.replace(/EXISTS \([\s\S]*?statement_timestamp\(\)\)/,
  "accounts.id IN (SELECT s.account_id FROM sessions s WHERE s.expires_at > statement_timestamp())");
if (asSet === exists) throw new Error("the sign-in condition was not replaced");
const line = `${NO_BLOCK} AND NOT ${lineBlockedSql("$1", "accounts.id")}`;
const rules = { "before": NO_BLOCK, "after, EXISTS": `${line} AND ${exists}`, "after, set": `${line} AND ${asSet}` };
const discovery = (rule) => `SELECT id AS "accountId", handle, interests, languages FROM accounts
  WHERE id <> $1 AND status = 'active' AND declared_adult AND profile_set AND ${rule}
    AND ($2::text IS NULL OR id COLLATE "C" > $2)
    AND (cardinality($3::text[]) = 0 OR interests && $3)
    AND (cardinality($4::text[]) = 0 OR languages && $4)
  ORDER BY id COLLATE "C" LIMIT $5`;
const one = (rule) => `SELECT id FROM accounts WHERE id = $2 AND id <> $1 AND status = 'active' AND ${rule}`;

await migrate(pool);
const client = await pool.connect();
const q = async (text, args = []) => (await client.query(text, args)).rows;
const person = (n) => `'acct_' || md5((${n})::text)`;
const explain = async (sql, args, analyze = true) =>
  (await q(`EXPLAIN ${analyze ? "(ANALYZE)" : ""} ${sql}`, args)).map((row) => row["QUERY PLAN"]);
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
  await q(`INSERT INTO sessions SELECT md5(id) || md5(handle), id, now() + interval '365 days'
    FROM accounts WHERE status = 'active' AND (abs(hashtext(id)) % 20) <> 0`);
  for (const table of ["accounts", "sessions", "blocks", "friendships", "friend_requests"]) await q(`ANALYZE ${table}`);

  const viewers = ["acct_none", "acct_few", "acct_lots"];
  for (const jit of ["on", "off"]) {
    await q(`SET jit = ${jit}`);
    for (const viewer of viewers) {
      for (const interests of [[], ["chess"]]) {
        const runs = Object.fromEntries(Object.keys(rules).map((form) => [form, []]));
        for (let run = 0; run < 16; run++) {
          for (const [form, rule] of Object.entries(rules)) {
            const started = performance.now();
            await q(discovery(rule), [viewer, null, interests, [], 51]);
            if (run > 0) runs[form].push(performance.now() - started);
          }
        }
        const median = Object.entries(runs).map(([form, times]) => `${form} ${times.sort((a, b) => a - b)[7].toFixed(1)}`);
        console.log(`jit ${jit}, ${viewer}, ${interests.length ? "no hits   " : "first page"}: ${median.join(" | ")} ms`);
      }
    }
    // One person, as the profile read and the request check ask.
    const single = [];
    for (const [form, rule] of Object.entries(rules)) {
      const runs = [];
      for (let run = 0; run < 16; run++) {
        const started = performance.now();
        await q(one(rule), ["acct_few", `acct_lots`]);
        if (run > 0) runs.push(performance.now() - started);
      }
      single.push(`${form} ${runs.sort((a, b) => a - b)[7].toFixed(2)}`);
    }
    console.log(`jit ${jit}, one person: ${single.join(" | ")} ms`);
  }

  await q("SET jit = on");
  for (const [form, rule] of Object.entries(rules)) {
    console.log(`--- plan, discovery, acct_few, ${form}`);
    console.log((await explain(discovery(rule), ["acct_few", null, [], [], 51])).filter((text) =>
      /Limit|Sort|Anti Join|Seq Scan on accounts|SubPlan|sessions|JIT|Functions|Timing|Execution/.test(text)).join("\n"));
    console.log(`--- plan, one person, ${form}`);
    console.log((await explain(one(rule), ["acct_few", "acct_lots"])).filter((text) =>
      /sessions|SubPlan|Execution/.test(text)).join("\n"));
  }
  // What the planner does when the sign-ins do not fit in its hash table any more (here: the table is made small).
  await q("SET work_mem = '256kB'");
  for (const form of ["after, EXISTS", "after, set"]) {
    console.log(`--- work_mem 256kB, ${form}`);
    console.log((await explain(discovery(rules[form]), ["acct_few", null, [], [], 51], false)).filter((text) =>
      /Seq Scan on accounts|Filter|SubPlan|sessions/.test(text)).join("\n"));
  }
} finally {
  client.release();
  await pool.end();
  await owner.query(`DROP SCHEMA ${SCHEMA} CASCADE`);
  await owner.end();
}
