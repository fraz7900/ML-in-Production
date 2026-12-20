// F-T-029-471 reproduction (Opus second review, PR #119 at cf959d6, D-166).
// withoutPostCommit drops the WHOLE deliver(...) / deliver.required(...) call text, not only the closure. Arguments
// that are evaluated eagerly, inside the membership transaction, are therefore hidden from the S0-2 walk.
// Run from projects/yaarian/services/backend of a worktree at cf959d6:
//   npx tsx <this file> <absolute path to that backend's src/lock-sites.ts>
// Also F-T-029-472: a comment containing "deliver(" starts the same textual match and swallows the code after it.
// Observed at cf959d6: both controls print ["S0-2"]; the two eager-argument cases and the comment case print []
// (missed). Against the pre-D-166 scanner (git show 7ff75cb:.../lock-sites.ts saved to a file) every case prints ["S0-2"].
import { pathToFileURL } from "node:url";

const target = process.argv[2];
if (!target) throw new Error("usage: tsx pr119-d166-opus-471.ts /abs/path/to/src/lock-sites.ts");
void main(target);

async function main(lockSites: string): Promise<void> {
const { s0Violations } = await import(pathToFileURL(lockSites).href) as {
  s0Violations: (sources: ReadonlyMap<string, string>) => Array<{ rule: string }>;
};

const route = (path: string, body: string) => `  app.post("${path}", async () => {\n${body}\n  });`;
const keys = 'await lockPairKeys(db, [a, b], "exclusive");';
const fenced = (blockBody: string) => new Map(Object.entries({
  "db.ts": [
    "export async function lockPairKeys(db: PoolClient, ids: string[], pair: PairKeyMode): Promise<void> {",
    '  const seqs = (await db.query("SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [ids])).rows;',
    '  for (const seq of seqs) await db.query("SELECT pg_advisory_xact_lock_shared(0, $1)", [seq]);',
    "  if (seqs.length !== 2) return;",
    '  await db.query(pair === "shared" ? "SELECT pg_advisory_xact_lock_shared($1, $2)" : "SELECT pg_advisory_xact_lock($1, $2)", seqs);',
    "}",
    "export async function lockAccounts(db, ...ids) {",
    '  await lockPairKeys(db, ids, "shared");',
    '  await db.query("SELECT * FROM accounts WHERE id = ANY($1) FOR UPDATE", [ids]);',
    "}",
  ].join("\n"),
  // Runs NOW (inside the caller's transaction) and returns the post-commit action.
  "rooms/cleanup.ts": "export async function prepareCleanup(db) {\n  await lockAccounts(db, a, b);\n  return () => undefined;\n}",
  "friends.ts": `export function register(app) {\n${route("/v1/friend-requests", keys)}\n${route("/v1/friend-requests/:id/actions", keys)}\n}`,
  "safety/routes.ts": `export function register(app) {\n${route("/v1/blocks", `${keys}\n${blockBody}`)}\n}`,
  "rooms/media.ts": "await client.query(`SELECT pg_advisory_lock(${SEND_LOCK})`);\nawait client.query(`SELECT pg_advisory_unlock(${SEND_LOCK})`);",
}));

const cases: Array<[string, string]> = [
  ["control: plain in-transaction call", "await prepareCleanup(db);"],
  ["eager argument of deliver.required (runs in the transaction)", "deliver.required(await prepareCleanup(db));"],
  ["eager recipient list of deliver (runs in the transaction)", "deliver((await lockAccounts(db, a, b), [a]), (account) => notify(account));"],
  // F-T-029-472: the textual match also starts inside comments and strings and then swallows later code.
  ["comment mentioning deliver( before an in-transaction call", "// queued with deliver( later\nawait prepareCleanup(db);\nnotify(a);"],
  // Control: a balanced string such as "deliver(" closes at its own ")" and swallows nothing (prints ["S0-2"]).
  ["string containing deliver( before an in-transaction call (control)",'log("deliver(");\nawait prepareCleanup(db);\nnotify(a);'],
];
for (const [name, body] of cases) {
  console.log(name, JSON.stringify(s0Violations(fenced(body)).map(({ rule }) => rule.slice(0, 4))));
}
}
