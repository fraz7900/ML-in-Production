// The discovery list through the app itself: pools from createAppPool, the SQL that GET /v1/discovery sends, on the
// same 20,000 people, viewer with 2 closed accounts. Run from services/backend:
//   node --experimental-transform-types --input-type=module < real.mjs
import { randomBytes } from "node:crypto";
import { registerHooks } from "node:module";
import pg from "pg";

registerHooks({ resolve(specifier, context, next) {
  const local = specifier.startsWith(".") && specifier.endsWith(".js") && context.parentURL?.includes("/backend/src/");
  return next(local ? `${specifier.slice(0, -3)}.ts` : specifier, context);
} });
const backend = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra/projects/yaarian/services/backend";
const { buildApp, createAppPool } = await import(`file://${backend}/src/app.ts`);
const { readConfig } = await import(`file://${backend}/src/config.ts`);
const { lineBlockedSql, shownSql, migrate } = await import(`file://${backend}/src/db.ts`);
const { digest } = await import(`file://${backend}/src/auth/replace.ts`);
const { INTERESTS } = await import(`file://${backend}/src/catalog.ts`);

const SCHEMA = "measure_t048_s6";
const url = new URL("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_t009_test"); // pragma: allowlist secret
const plain = url.href;
const owner = new pg.Client({ connectionString: plain });
await owner.connect();
await owner.query(`CREATE SCHEMA ${SCHEMA}`);
await owner.query(`SET search_path = ${SCHEMA}`);

// The pool under test is exactly createAppPool's. The schema is named after connecting, so that the URL stays plain.
const pool = createAppPool(plain, 4);
pool.on("connect", (client) => { client.query(`SET search_path = ${SCHEMA}`); });
let app;
const q = async (text, args = []) => (await owner.query(text, args)).rows;
const person = (n) => `'acct_' || md5((${n})::text)`;
try {
  const migrating = new pg.Pool({ connectionString: plain, options: `-c search_path=${SCHEMA}`, max: 2 });
  await migrate(migrating);
  await migrating.end();
  const PEOPLE = 20_000;
  await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, interests, languages, profile_set)
    SELECT ${person("n")}, 'pp' || translate(n::text, '0123456789', 'abcdefghij'), '2026-12-16', true, '{music}', '{en}',
      true FROM generate_series(1, ${PEOPLE}) n`);
  await q(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
    SELECT 'freq_' || n, ${person("n")}, ${person("n - 1")}, 'new_here', 'pending', now(), now() + interval '14 days'
    FROM generate_series(2, ${PEOPLE}) n`);
  await q(`INSERT INTO friendships (id, account_a, account_b, since)
    SELECT 'fshp_' || n, LEAST(a COLLATE "C", b), GREATEST(a COLLATE "C", b), now()
    FROM (SELECT n, ${person("n")} AS a, ${person("n - 2")} AS b FROM generate_series(3, ${PEOPLE}) n) x`);
  await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, interests, languages, profile_set, line_id)
    VALUES ('acct_few', 'few', '2026-12-16', true, '{music}', '{en}', true, md5('few')::uuid)`);
  await q(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, line_id, closed_at)
    SELECT 'acct_few' || n, 'few' || n, '2026-12-16', true, 'closed', md5('few')::uuid, now()
    FROM generate_series(1, 2) n`);
  await q(`INSERT INTO blocks SELECT ${person("b")}, 'acct_few' || n
    FROM generate_series(1, 2) n, generate_series(1, 20) b`);
  await q(`INSERT INTO friendships (id, account_a, account_b, since) SELECT 'fshp_few',
    LEAST(${person(1)} COLLATE "C", 'acct_few'), GREATEST(${person(1)} COLLATE "C", 'acct_few'), now()`);
  await q(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at, held)
    SELECT 'freq_few' || n, ${person("n")}, 'acct_few', 'new_here', 'pending', now(),
      now() + interval '14 days', n = 3 FROM generate_series(2, 3) n`);
  await q(`INSERT INTO sessions SELECT md5(id) || md5(handle), id, now() + interval '365 days'
    FROM accounts WHERE status = 'active' AND (abs(hashtext(id)) % 20) <> 0 AND id <> 'acct_few'`);
  const token = `yr1_${randomBytes(32).toString("base64url")}`;
  await q("INSERT INTO sessions VALUES ($1, 'acct_few', now() + interval '1 day')", [digest(token)]);
  for (const table of ["accounts", "sessions", "blocks", "friendships", "friend_requests"]) await q(`ANALYZE ${table}`);

  // Watch the pool for the list's statement while the route runs.
  const seen = [];
  const send = pool.query.bind(pool);
  pool.query = (text, values) => {
    if (typeof text === "string" && text.includes('ORDER BY id COLLATE "C"')) seen.push({ text, values });
    return send(text, values);
  };
  app = buildApp({ config: readConfig({ ...process.env, DEPLOY_ENV: "test", DATABASE_URL: plain }),
    pools: { foreground: pool, maintenance: pool, delivery: pool, preAuth: pool }, redisPrefix: `${SCHEMA}:${Date.now()}` });
  await app.ready();
  console.log(`SHOW jit on a connection of the pool: ${(await send("SHOW jit")).rows[0].jit}`);

  const other = INTERESTS.find((interest) => interest !== "music");
  // The route needs a filter: everybody has "music", nobody has the other interest.
  for (const [label, query] of [["first page", "?interests=music"], ["no hits", `?interests=${other}`]]) {
    seen.length = 0;
    const reply = await app.inject({ url: `/v1/discovery${query}`, headers: { authorization: `Bearer ${token}` } });
    if (reply.statusCode !== 200 || seen.length !== 1) throw new Error(`route: ${reply.statusCode}, ${seen.length}`);
    const after = seen[0];
    const before = { text: after.text.replace(lineBlockedSql("$1", "accounts.id"), "false")
      .replace(shownSql("$1", "accounts.id"), "true"), values: after.values };
    if (before.text === after.text || /sessions|line_id/.test(before.text)) throw new Error("rules not removed");
    const runs = { before: [], after: [] };
    for (let run = 0; run < 16; run++) {
      for (const [form, statement] of Object.entries({ before, after })) {
        const started = performance.now();
        await send(statement.text, statement.values);
        if (run > 0) runs[form].push(performance.now() - started);
      }
    }
    const median = (times) => times.sort((a, b) => a - b)[7].toFixed(1);
    const plan = (await send(`EXPLAIN (ANALYZE) ${after.text}`, after.values)).rows.map((row) => row["QUERY PLAN"]);
    console.log(`${label}: ${reply.json().items.length} shown; before S4 ${median(runs.before)} ms, after S6 ${
      median(runs.after)} ms; plan: ${plan.some((line) => line.includes("JIT")) ? "JIT" : "no JIT"}, ${
      plan.find((line) => line.includes("Execution Time"))}`);
  }
} finally {
  if (app) await app.close();
  if (!pool.ended) await pool.end();
  await owner.query(`DROP SCHEMA ${SCHEMA} CASCADE`);
  await owner.end();
}
