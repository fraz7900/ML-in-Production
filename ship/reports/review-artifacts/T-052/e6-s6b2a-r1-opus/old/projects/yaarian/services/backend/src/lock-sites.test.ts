import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { FENCE_LANDED } from "./pair-lock-harness.js";
import { s0Violations, scanSource } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));

function productionSources(): Map<string, string> {
  const sources = new Map<string, string>();
  for (const entry of readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
    if (!entry.endsWith(".ts") || /\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry)) continue;
    sources.set(entry, readFileSync(`${SRC}${entry}`, "utf8"));
  }
  return sources;
}

it("inventories the call erasure pair key and call-row lock", () => {
  const file = "safety/erase/call-step.ts";
  expect(scanSource(file, productionSources().get(file)!).map(({ kind }) => kind)).toEqual(["helper-call", "row-lock"]);
});

// A fence that satisfies every S0 rule, and the mutations the round-1 reviews showed the old scan accepted.
const route = (path: string, body: string) => `  app.post("${path}", async () => {\n${body}\n  });`;
const keys = 'await lockPairKeys(db, [a, b], "exclusive");';
const SHARED_P = '"SELECT pg_advisory_xact_lock_shared($1, $2)"';
const EXCLUSIVE_P = '"SELECT pg_advisory_xact_lock($1, $2)"';
const fenced = (overrides: Record<string, string> = {}) => new Map(Object.entries({
  // The key function has the shape of the real S0b helper (91eed5e db.ts): A per account, then P in the caller's mode.
  "db.ts": [
    "export async function lockPairKeys(db: PoolClient, ids: string[], pair: PairKeyMode): Promise<void> {",
    "  const seqs = (await db.query<{ lock_seq: number }>(",
    '    "SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[...new Set(ids)]],',
    "  )).rows.map((row) => row.lock_seq);",
    '  for (const seq of seqs) await db.query("SELECT pg_advisory_xact_lock_shared(0, $1)", [seq]);',
    "  if (seqs.length !== 2) return;",
    `  await db.query(pair === "shared" ? ${SHARED_P} : ${EXCLUSIVE_P}, seqs);`,
    "}",
    "export async function lockAccounts(db, ...ids) {",
    '  await lockPairKeys(db, ids, "shared");',
    '  await db.query("SELECT * FROM accounts WHERE id = ANY($1) FOR UPDATE", [ids]);',
    "}",
  ].join("\n"),
  "friends.ts": `export function register(app) {\n${route("/v1/friend-requests", keys)}\n${route("/v1/friend-requests/:id/actions", keys)}\n}`,
  "safety/routes.ts": `export function register(app) {\n${route("/v1/blocks", keys)}\n}`,
  "rooms/media.ts": 'await client.query(`SELECT pg_advisory_lock(${SEND_LOCK})`);\nawait client.query(`SELECT pg_advisory_unlock(${SEND_LOCK})`);',
  ...overrides,
}));
const swap = (file: string, from: string, to: string) => {
  const base = fenced();
  return fenced({ [file]: base.get(file)!.replace(from, to) });
};

describe("T-029 S0a static lock-site scan (P-static)", () => {
  it("[scanner] finds explicit locks, advisory forms, helper calls and implicit shared-row updates", () => {
    const sites = scanSource("x.ts", [
      "// FOR UPDATE in a comment is ignored",
      "export async function lockAccounts(db) {",
      'await db.query("SELECT 1 FROM accounts FOR NO KEY UPDATE")',
      "await db.query(`UPDATE friendships SET warmed_up_at = now()`)",
      'await db.query("SELECT pg_advisory_lock (1), pg_advisory_xact_lock_shared(0, 2)")',
      "await lockAccounts(db, a, b)",
    ].join("\n"));
    expect(sites.map((site) => [site.line, site.kind])).toEqual([
      [3, "row-lock"], [4, "implicit-update"], [5, "advisory-session"], [5, "advisory-xact"], [6, "helper-call"],
    ]);
  });

  it("[S0 rules] accept a complete fence", () => {
    expect(s0Violations(fenced())).toEqual([]);
  });

  it("[S0 rules] accept a multi-line key on the transaction's own client and a plain pool read", () => {
    const own = 'await client.query(\n  "SELECT pg_advisory_xact_lock_shared(0, $1)", [1]);\nawait pool.query("SELECT 1");\n// pool.query(pg_advisory_xact_lock in a comment)';
    expect(s0Violations(fenced({ "calls/routes.ts": own }))).toEqual([]);
  });

  // D-166: the closures passed to deliver( and deliver.required( run after COMMIT, in their own transactions, so the S0-2
  // callee walk of a membership route stops there. Anything the route does inside its own transaction is still walked.
  // prepareCleanup runs NOW, inside the caller's transaction, and returns the post-commit action (Opus 471).
  // T-029 S5d-1 (D-155 item 2): the file was `rooms/cleanup.ts`; rooms/** now rejects any account lock by itself (rule S5d-1), and
  // these cases are about the S0-2 callee walk, so only the fixture's file name moved.
  const cleanup = { "cleanup.ts": [
    "export async function cleanRoom(db) {\n  await lockAccounts(db, a, b);\n}",
    "export async function prepareCleanup(db) {\n  await lockAccounts(db, a, b);\n  return () => undefined;\n}",
  ].join("\n") };
  const blockWith = (body: string) =>
    fenced({ ...cleanup, "safety/routes.ts": `export function register(app) {\n${route("/v1/blocks", `${body}\n${keys}`)}\n}` });

  it("[S0 rules] still flag an account lock taken inside the membership transaction (D-166 positive control)", () => {
    expect(s0Violations(blockWith("await cleanRoom(db);")).map(({ rule }) => rule.slice(0, 4))).toEqual(["S0-2"]);
    expect(s0Violations(blockWith("deliver.required(() => audit(db));\nawait cleanRoom(db);")).map(({ rule }) => rule.slice(0, 4))).toEqual(["S0-2"]);
  });

  it("[S0 rules] do not follow a closure passed to deliver( or deliver.required( (D-166)", () => {
    expect(s0Violations(blockWith("deliver.required(() => cleanRoom(db));"))).toEqual([]);
    expect(s0Violations(blockWith("deliver([a], (account) => {\n  void cleanRoom(account);\n});"))).toEqual([]);
    expect(s0Violations(blockWith("deliver.required(async () => (await lockAccounts(db, a, b)));"))).toEqual([]);
  });

  // F-T-029-461: only function-literal arguments run after COMMIT; the other arguments (recipient lists) are evaluated
  // inside the transaction and stay walked.
  it("[S0 rules] still walk the non-closure arguments of deliver( and deliver.required( (F-T-029-461)", () => {
    const recipients = "(await lockAccounts(db, a, b)).has(a) ? [a] : []";
    for (const body of [
      `deliver(${recipients}, (account) => audit(account));`,
      `deliver.required(${recipients}, async () => audit(db));`,
      `const targets = ${recipients};\ndeliver(targets, () => audit(db));`,
      `deliver(function (account) { return audit(account); }, [await lockAccounts(db, a, b)]);`,
      `deliver(a, deliver(${recipients}, () => audit(db)));`,
      "deliver.required(await prepareCleanup(db));",
      "deliver((await lockAccounts(db, a, b), [a]), (account) => notify(account));",
    ]) {
      expect(s0Violations(blockWith(body)).map(({ rule }) => rule.slice(0, 4)), body).toEqual(["S0-2"]);
    }
  });

  // F-T-029-462: a comment never hides, and never starts, a deliver( call; a // inside a string is not a comment.
  it("[S0 rules] ignore comments when walking a membership route (F-T-029-462)", () => {
    for (const body of [
      "// deliver( registers work for later\nawait cleanRoom(db);",
      "/* deliver.required( */\nawait cleanRoom(db);",
      "// deliver(\nawait cleanRoom(db); // deliver(",
      'const url = "http://example.test/x"; // deliver(\nawait cleanRoom(db);',
      "// queued with deliver( later\nawait prepareCleanup(db);\nnotify(a);",
      // A string containing deliver( is harmless (Opus 472 control): it closes at its own parenthesis.
      'log("deliver(");\nawait prepareCleanup(db);\nnotify(a);',
    ]) {
      expect(s0Violations(blockWith(body)).map(({ rule }) => rule.slice(0, 4)), body).toEqual(["S0-2"]);
    }
    expect(s0Violations(blockWith("// await cleanRoom(db);\n/* await lockAccounts(db, a, b); */"))).toEqual([]);
  });

  it.each<[string, Map<string, string>, string]>([
    ["no shared account key",swap("db.ts", "pg_advisory_xact_lock_shared(0, $1)", "pg_advisory_xact_lock_shared(7, $1)"), "S0-1"],
    ["pair key skipped (Opus 323 mutation i)", swap("db.ts", `  await db.query(pair === "shared" ? ${SHARED_P} : ${EXCLUSIVE_P}, seqs);\n`, ""), "S0-1"],
    ["shared P removed from the pair helper (Astra 303, 323)", swap("db.ts", `pair === "shared" ? ${SHARED_P} : `, ""), "S0-1"],
    ["exclusive P removed from the pair helper", swap("db.ts", `pair === "shared" ? ${SHARED_P} : ${EXCLUSIVE_P}`, SHARED_P), "S0-1"],
    ["a transaction key on the pool across lines (Astra 303)", fenced({ "calls/routes.ts": 'await pool.query(\n  "SELECT pg_advisory_xact_lock_shared(0, $1)", [1]);' }), "S0-5"],
    ["a transaction key on the pool in a template literal", fenced({ "calls/routes.ts": "await services.pool.query(`\n  SELECT pg_advisory_xact_lock($1, $2)\n`, ids);" }), "S0-5"],
    ["P taken before A", fenced({ "db.ts": [
      "export async function lockPairKeys(db) {",
      '  await db.query("SELECT pg_advisory_xact_lock_shared($1, $2)");',
      '  await db.query("SELECT pg_advisory_xact_lock_shared(0, $1)");',
      "}",
      "export async function lockAccounts(db) {",
      "  await lockPairKeys(db);",
      '  await db.query("SELECT * FROM accounts FOR UPDATE");',
      "}",
    ].join("\n") }), "S0-1"],
    ["account FOR UPDATE before the keys", swap("db.ts", '  await lockPairKeys(db, ids, "shared");\n', ""), "S0-1"],
    ["direct account FOR UPDATE in block (Opus 323 mutation ii)", swap("safety/routes.ts", keys, 'await db.query("SELECT 1 FROM accounts WHERE id = ANY($1) FOR UPDATE");' + keys), "S0-1"],
    ["direct account FOR UPDATE in a membership route", swap("friends.ts", keys, 'await db.query("SELECT 1 FROM accounts FOR UPDATE");' + keys), "S0-2"],
    ["old helper through an alias", fenced({ "friends.ts": `import { lockAccounts as lockPair } from "./db.js";\nexport function register(app) {\n${route("/v1/friend-requests", "await lockPair(db, a, b);")}\n${route("/v1/friend-requests/:id/actions", keys)}\n}` }), "S0-2"],
    ["old helper through a local wrapper", fenced({ "safety/routes.ts": `async function guard(db) {\n  await lockAccounts(db, a, b);\n}\nexport function register(app) {\n${route("/v1/blocks", "await guard(db);" + keys)}\n}` }), "S0-2"],
    ["membership with a shared pair key only", swap("safety/routes.ts", '"exclusive"', '"shared"'), "S0-2"],
    ["a second session lock", fenced({ "friends.ts": 'await db.query("SELECT pg_advisory_lock (1, 2)");' }), "S0-5"],
    ["a second session lock in media.ts", swap("rooms/media.ts", "pg_advisory_unlock", "pg_advisory_lock"), "S0-5"],
    ["pg_advisory_unlock_all", swap("rooms/media.ts", "pg_advisory_unlock(", "pg_advisory_unlock_all("), "S0-5"],
    ["a transaction key on the pool", fenced({ "calls/routes.ts": 'await pool.query("SELECT pg_advisory_xact_lock($1, $2)");' }), "S0-5"],
  ])("[S0 rules] reject %s", (_name, sources, rule) => {
    expect(s0Violations(sources).map((found) => found.rule.slice(0, 4))).toContain(rule);
  });

  it("reports the S0 rules against the backend sources (enforced once the fence lands)", () => {
    // Arrange
    const sources = productionSources();
    const sites = [...sources].flatMap(([file, source]) => scanSource(file, source));
    // Act
    const violations = s0Violations(sources);
    // Assert: the scan is meaningful on every head; S0b sets YAARIAN_T029_S0_FENCE=1 and makes the list empty.
    expect(sites.some((site) => site.file === "db.ts" && site.kind === "row-lock")).toBe(false);
    expect(sites.some((site) => site.file === "consent/routes.ts" && site.kind === "row-lock")).toBe(true);
    expect(sites.some((site) => site.file === "rooms/media.ts" && site.kind === "advisory-session")).toBe(true);
    const lines = violations.map(({ rule, file, line, note }) => `${rule}: ${file}:${line}${note ? ` ${note}` : ""}`);
    process.stdout.write(`\n[T-029 S0 scan] ${sites.length} lock sites, ${lines.length} S0 violations (` +
      `${FENCE_LANDED ? "enforced" : "report only"})\n${lines.join("\n")}\n` +
      `${process.env.YAARIAN_LOCK_SCAN_REPORT === "1" ? `${sites.map((s) => `${s.file}:${s.line} ${s.kind} ${s.text}`).join("\n")}\n` : ""}`);
    if (FENCE_LANDED) expect(lines).toEqual([]);
  });

  it.each([
    ["outside allowed files", "calls/routes.ts", 'await db.query("SELECT 1 FROM account_erasures");'],
    ["UPDATE ONLY", "auth/delete-account.ts", 'await db.query("UPDATE ONLY account_erasures SET sign_in_hash = NULL");'],
    ["DELETE", "staff/codes.ts", 'await db.query("DELETE FROM account_erasures");'],
    ["DELETE FROM ONLY", "staff/read.ts", 'await db.query("DELETE FROM ONLY account_erasures");'],
    ["public. prefix", "staff/decide.ts", 'await db.query("UPDATE public.account_erasures SET sign_in_hash = NULL");'],
    ["comment between words", "staff/decide.ts", 'await db.query("UPDATE /* c */ account_erasures SET sign_in_hash = NULL");'],
    ["escaped line break", "calls/routes.ts", 'await db.query("SELECT 1 FROM account_\\\nerasures");'],
    ["TRUNCATE", "auth/delete-account.ts", 'await db.query("TRUNCATE account_erasures");'],
    ["MERGE", "staff/codes.ts", 'await db.query("MERGE INTO account_erasures e USING x ON true WHEN MATCHED THEN DELETE");'],
    ["upsert (ON CONFLICT DO UPDATE)", "auth/delete-account.ts", 'await db.query("INSERT INTO account_erasures (account_id) VALUES ($1) ON CONFLICT (account_id) DO UPDATE SET sign_in_hash = NULL");'],
    ["second statement in small-clean.ts without lock", "auth/small-clean.ts",
      'await db.query("WITH v AS (SELECT 1 FROM account_erasures FOR UPDATE SKIP LOCKED) UPDATE account_erasures SET sign_in_hash = NULL");\nawait db.query("UPDATE account_erasures SET sign_in_hash = NULL");'],
  ])("522: rejects account_erasures %s", (_name, file, code) => {
    const mutated = fenced({ [file]: code });
    expect(s0Violations(mutated).some((v) => v.rule.includes("account_erasures"))).toBe(true);
  });

  const bioQuery = "UPDATE accounts SET bio = '' WHERE id = $1 AND bio = $2 AND bio <> ''\n"
    + "      AND NOT EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1) RETURNING id";
  const erasureRead = "EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1)";

  it("522: accepts the staff bio update's exact tombstone read", () => {
    const staff = productionSources().get("staff/decide.ts")!;
    expect(staff).toContain(bioQuery);
    for (const sql of [bioQuery, bioQuery.replace(erasureRead,
      "exists(\nselect 1\tFROM account_erasures\nwhere account_id=$12 )")]) {
      const source = fenced({ "staff/decide.ts": `await db.query(${JSON.stringify(sql)});` });
      expect(s0Violations(source).filter(({ rule }) => rule.includes("account_erasures"))).toEqual([]);
    }
  });

  it.each([
    ["bio update with a deleting CTE", "staff/decide.ts",
      `WITH erased AS (DELETE FROM account_erasures RETURNING account_id) ${bioQuery}`],
    ["bio update with a second statement", "staff/decide.ts",
      `${bioQuery}; UPDATE account_erasures SET sign_in_hash = NULL`],
    ["bio update with another subquery", "staff/decide.ts",
      `UPDATE accounts SET bio = '' WHERE id IN (SELECT account_id FROM account_erasures FOR UPDATE)`],
    ["bio update outside the file list", "profiles.ts", bioQuery],
    ["deletion with the exact predicate", "staff/decide.ts",
      `DELETE FROM account_erasures WHERE ${erasureRead}`],
    ["bio update in the small cleaner", "auth/small-clean.ts", bioQuery],
    ["update in the erase eligibility helper", "safety/erase/ended.ts", "UPDATE account_erasures SET sign_in_hash = NULL"],
    ["delete in the erase CLI", "safety/erase/main.ts", "DELETE FROM account_erasures"],
  ])("522: refuses %s", (_name, file, sql) => {
    const source = fenced({ [file]: `await db.query(${JSON.stringify(sql)});` });
    expect(s0Violations(source)).toContainEqual(expect.objectContaining({
      file, rule: expect.stringContaining("account_erasures"),
    }));
  });

  it.each(["safety/erase/ended.ts", "safety/erase/main.ts", "staff/read.ts"])(
    "590: rejects a tombstone insert in read-only %s",
    (file) => {
      for (const sql of [
        "INSERT INTO account_erasures (account_id) VALUES ($1)",
        'INSERT INTO "account_erasures" (account_id) VALUES ($1)',
        "WITH added AS (INSERT INTO /* tombstone */ account_erasures (account_id) VALUES ($1) RETURNING account_id) SELECT * FROM added",
        "insert into account_erasures (account_id) values ($1)",
        "Insert Into Account_Erasures (account_id) Values ($1)",
      ]) {
        const code = `await db.query(\`${sql}\`);`;
        expect.soft(s0Violations(fenced({ [file]: code })), sql).toContainEqual(expect.objectContaining({
          file, rule: expect.stringContaining("account_erasures"),
        }));
        for (const writer of ["auth/delete-account.ts", "staff/codes.ts"]) {
          expect(s0Violations(fenced({ [writer]: code })), sql).toEqual([]);
        }
      }
    },
  );

  it.each([
    ["calls/routes.ts", "SELECT 1 /* invitations */", "SELECT 1 FROM invitations"],
    ["staff/read.ts", "SELECT 1 FROM account_erasures /* no UPDATE */", "DELETE FROM account_erasures"],
    ["auth/small-clean.ts", "UPDATE account_erasures SET sign_in_hash = NULL FOR UPDATE /* no wait */ SKIP LOCKED",
      "UPDATE account_erasures SET sign_in_hash = NULL"],
  ])("570/580: explains a comment-sensitive violation in %s", (file, commentOnly, both) => {
    const scan = (sql: string) => s0Violations(fenced({ [file]: `await db.query(\`${sql}\`);` }));
    expect(scan(commentOnly)).toContainEqual(expect.objectContaining({ file, note: expect.stringContaining("//") }));
    expect(scan(both)).toContainEqual(expect.objectContaining({ file }));
    expect(scan(both).find((hit) => hit.file === file)).not.toHaveProperty("note");
  });

  it("613: words the note as a condition, as the statement behind a quoted comment mark is real", () => {
    const code = "await db.query(`SELECT '--'; DELETE FROM account_erasures`);";
    expect(s0Violations(fenced({ "staff/read.ts": code }))).toContainEqual(expect.objectContaining({
      file: "staff/read.ts", note: expect.stringContaining("if it is a note"),
    }));
  });

  describe.each([
    ["invitations", "calls/routes.ts", "T-051 the invitations table outside auth/invitations.ts and the registration"],
    ["account_erasures", "auth/small-clean.ts", "T-052 account_erasures update without FOR UPDATE SKIP LOCKED"],
  ])("530: SQL line comments in %s", (table, file, rule) => {
    it.each([
      ["real line break before DELETE", `-- comment\nDELETE FROM ${table}`],
      ["real line break before table", `DELETE FROM -- comment\n${table}`],
      ["escaped line break before DELETE", `-- comment\\nDELETE FROM ${table}`],
      ["escaped line break before table", `DELETE FROM -- comment\\n${table}`],
    ])("rejects a forbidden write with a %s", (_name, sql) => {
      const mutated = fenced({ [file]: `await db.query(\`${sql}\`);` });
      expect(s0Violations(mutated)).toContainEqual(expect.objectContaining({ file, rule }));
    });
  });

  describe.each([
    ["invitations", "calls/routes.ts", "T-051 the invitations table outside auth/invitations.ts and the registration"],
    ["account_erasures", "auth/small-clean.ts", "T-052 account_erasures update without FOR UPDATE SKIP LOCKED"],
  ])("560: quoted comment markers with %s", (table, file, rule) => {
    it.each([
      ["a preceding quoted line comment marker", `SELECT '--'; DELETE FROM ${table}`],
      ["surrounding quoted block comment markers", `SELECT '/*'; DELETE FROM ${table}; SELECT '*/'`],
      ["a quoted line comment marker in DELETE", `DELETE FROM ${table} WHERE note = '--'`],
      ["a quoted line comment marker in UPDATE", `UPDATE ${table} SET note = '--' WHERE false`],
    ])("rejects a forbidden write with %s", (_name, sql) => {
      const mutated = fenced({ [file]: `await db.query(\`${sql}\`);` });
      expect(s0Violations(mutated)).toContainEqual(expect.objectContaining({ file, rule }));
    });
  });

  it.each(["-- FOR UPDATE SKIP LOCKED", "/* FOR UPDATE SKIP LOCKED */"])(
    "551: rejects a cleaner update with the lock only in %s", (comment) => {
      const file = "auth/small-clean.ts";
      const mutated = fenced({ [file]: `await db.query(\`UPDATE account_erasures SET sign_in_hash = NULL ${comment}\`);` });
      expect(s0Violations(mutated)).toContainEqual(expect.objectContaining({
        file, rule: "T-052 account_erasures update without FOR UPDATE SKIP LOCKED",
      }));
    },
  );
});
