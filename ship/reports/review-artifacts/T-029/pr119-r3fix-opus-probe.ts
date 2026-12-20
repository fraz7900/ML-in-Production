// Opus r3fix probe (PR #119 at 9379254; F-T-029-471/472 recheck, F-T-029-491/492/493).
// Run from projects/yaarian/services/backend: npx tsx <this file> <absolute path to src/lock-sites.ts>
// Prints PASS/MISS per shape. Observed at 9379254: MISS only for "regex with // before lock same line" (491),
// "regex with quote in closure, lock after" (492) and "function IIFE arg (eager)" (493). The cf959d6 scanner
// catches 491 and 492 but misses the 471/472 shapes and 493; the 7ff75cb (pre-D-166) scanner catches every S0-2 shape.
import { pathToFileURL } from "node:url";

const target = process.argv[2];
if (!target) throw new Error("usage: tsx probe.ts /abs/path/to/lock-sites.ts");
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
    "rooms/cleanup.ts": [
      "export async function cleanRoom(db) {\n  await lockAccounts(db, a, b);\n}",
      "export async function prepareCleanup(db) {\n  await lockAccounts(db, a, b);\n  return () => undefined;\n}",
      "export async function notifyAll(db) {\n  await lockAccounts(db, a, b);\n}",
    ].join("\n"),
    "friends.ts": `export function register(app) {\n${route("/v1/friend-requests", keys)}\n${route("/v1/friend-requests/:id/actions", keys)}\n}`,
    "safety/routes.ts": `export function register(app) {\n${route("/v1/blocks", `${keys}\n${blockBody}`)}\n}`,
    "rooms/media.ts": "await client.query(`SELECT pg_advisory_lock(${SEND_LOCK})`);\nawait client.query(`SELECT pg_advisory_unlock(${SEND_LOCK})`);",
  }));

  // [label, body, expected]: "S0-2" = must be caught (in-transaction lock); "ok" = post-commit only, must not be flagged.
  const cases: Array<[string, string, "S0-2" | "ok"]> = [
    ["471 eager deliver.required arg", "deliver.required(await prepareCleanup(db));", "S0-2"],
    ["471 eager recipient list", "deliver((await lockAccounts(db, a, b), [a]), (account) => notify(account));", "S0-2"],
    ["472 comment with deliver(", "// queued with deliver( later\nawait prepareCleanup(db);\nnotify(a);", "S0-2"],
    ["control: string deliver(", 'log("deliver(");\nawait prepareCleanup(db);', "S0-2"],
    ["template with // then lock", "const u = `http://x/${id}`;\nawait cleanRoom(db);", "S0-2"],
    ["template with // and deliver( text", "const u = `http://x/deliver(`;\nawait cleanRoom(db);", "S0-2"],
    ["template with // and lock on same line", "log(`http://x`); await cleanRoom(db);", "S0-2"],
    ["template with nested template", "log(`a ${`b`} c`); await cleanRoom(db);", "S0-2"],
    ["template with ${ \"`\" }", 'log(`a ${"`"} c`); await cleanRoom(db);', "S0-2"],
    ["multi-line block comment with deliver(", "/*\n * deliver(\n * later\n */\nawait cleanRoom(db);", "S0-2"],
    ["block comment inside deliver args", "deliver(/* (x) => */ await prepareCleanup(db), () => a);", "S0-2"],
    ["closure first, eager second", "deliver(() => audit(db), await prepareCleanup(db));", "S0-2"],
    ["async closure first, eager second", "deliver(async (x) => { await notify(x); }, await prepareCleanup(db));", "S0-2"],
    ["named action reference (post-commit)", "deliver([a, b], notifyAll);", "ok"],
    ["named action factory call (eager)", "deliver([a, b], prepareCleanup(db));", "S0-2"],
    ["nested deliver eager", "deliver(a, deliver(await prepareCleanup(db), () => b));", "S0-2"],
    ["deliver inside closure (post-commit)", "deliver([a], () => deliver(lockAccounts(db, a, b), () => x));", "ok"],
    ["closure lock only (post-commit)", "deliver([a], async () => { await cleanRoom(db); });", "ok"],
    ["typed closure lock only", "deliver([a], async (x: string): Promise<void> => { await cleanRoom(db); });", "ok"],
    ["function expr closure", "deliver.required(async function () { await cleanRoom(db); });", "ok"],
    ["regex with // before lock same line", "if (/^https?:\\/\\//.test(u)) await cleanRoom(db);", "S0-2"],
    ["regex with // then lock next line", "const ok = /^https?:\\/\\//.test(u);\nawait cleanRoom(db);", "S0-2"],
    ["regex with quote in closure, lock after", "deliver([a], (x) => /'/.test(x));\nawait cleanRoom(db);\nlog('y');", "S0-2"],
    ["regex with quote, comment deliver( after", "const q = /\"/;\n// deliver(\nawait cleanRoom(db);\nlog(\"z\");", "S0-2"],
    ["function IIFE arg (eager)", "deliver([a], function () { return prepareCleanup(db); }());", "S0-2"],
    ["apostrophe in line comment", "// don't lock here\nawait cleanRoom(db);", "S0-2"],
    ["apostrophe in block comment", "/* it's fine */ await cleanRoom(db);", "S0-2"],
    ["deliver.required with space", "deliver . required(await prepareCleanup(db));", "S0-2"],
    ["unterminated deliver( at end", "await cleanRoom(db);\ndeliver(", "S0-2"],
    // Astra 481/482 shapes, confirmed: both MISS at 9379254; the first PASSes at cf959d6, the second MISSes there too.
    ["regex /\\/*$/ then lock next line", "const t = u.replace(/\\/*$/, \"\");\nawait cleanRoom(db);", "S0-2"],
    ["function expr .bind with eager arg", "deliver.required(function (p) { return p; }.bind(null, await prepareCleanup(db)));", "S0-2"],
    // Control: the odd-quote regex shape of rooms/webhook.ts:53 happens to stay caught (PASS).
    ["regex odd quote like webhook.ts:53, lock in later stmt", "deliver([a], (p) => p.replace(/^c=\"?([^\"]*)\"?$/, \"c=$1\") === \"c=u\");\nawait cleanRoom(db);\nlog(\"x\");", "S0-2"],
  ];
  for (const [label, body, want] of cases) {
    const got = s0Violations(fenced(body)).map(({ rule }) => rule.slice(0, 4));
    const result = got.includes("S0-2") ? "S0-2" : got.length === 0 ? "ok" : JSON.stringify(got);
    console.log(`${result === want ? "PASS" : "MISS"}  ${label}  got=${JSON.stringify(got)} want=${want}`);
  }
}
