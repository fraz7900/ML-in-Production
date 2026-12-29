// Opus, round 3 of T-052 S7. FAULTS="end:model,bio:worlds,none:trials": one vitest project each, with the fault planted while
// a source is loaded; no file under src/ is changed. S7_OLD=1 loads the five S7 test files of the round-2 head with git show.
// Each planted load, and each proof that the planted code ran, writes a line to marks.log.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { own } from "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/extra.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const E = "src/safety/erase/";
const chat = (body) => [[E + "chat-step.ts", "if (batch.deleted > 0) {", "if (batch.deleted > 0) {\n" + body]];
const removed = "SELECT 1 FROM friendships WHERE id=$1 AND removed_at IS NOT NULL";
const insert = "INSERT INTO consents VALUES ($1,$2) ON CONFLICT DO NOTHING";
const erase = "DELETE FROM consents WHERE friendship_id=$1 AND account_id=$2";
const flip = "UPDATE accounts SET receive_calls=NOT receive_calls WHERE profile_erased_at IS NULL";
const shiftChat = (h) => [[E + "ended.ts", "${ended} < ${line} AND ${ended} <= statement_timestamp() - interval '48 hours'",
  "${ended} < ${line} + interval '" + h + " hour' AND ${ended} <= statement_timestamp() - interval '" + (48 - h) + " hours'"]];
const route = (body) => [["src/consent/routes.ts", "const body = parse(CallConsentUpdate, request.body);",
  `const body = parse(CallConsentUpdate, request.body);
    if ((await pool.query("${removed}",[id])).rowCount) { ${body} }`]];

const ROUND2 = {
  ...own,
  // 2105: the answer goes out first, or two requests in flight undo each other
  delay: [["src/consent/v3.ts", "requireSame(update.friendshipId, id);", `requireSame(update.friendshipId, id);
    if ((await pool.query("${removed}",[id])).rowCount) { await sleep(1400);
      const r = await pool.query(update.enabled?"${insert}":"${erase}",[id,me]); s7Proof("late "+update.enabled+" "+r.rowCount); throw new HttpError(404,"not_found"); }`]],
  undone: route(`await pool.query("${insert}",[id,me]); const r = await pool.query("${erase}",[id,me]); s7Proof("undone "+r.rowCount);`),
  chain: chat(`const c = await pool.connect();
    try { await c.query("BEGIN"); await c.query("${flip}"); await c.query("COMMIT AND CHAIN");
      await c.query("${flip}"); await c.query("COMMIT"); s7Proof("chained"); } finally { c.release(); }`),
  laterClosed: [[E + "ended.ts", "`LEAST(\n  ${account}.closed_at,", "`COALESCE(\n  ${account}.closed_at,"]],
  latestEnd: [[E + "ended.ts", "export const endedForGoodAtSql = (friendship: string): string => `LEAST(",
    "export const endedForGoodAtSql = (friendship: string): string => `GREATEST("]],
  v3confirm: [["src/consent/v3.ts", "const { scope } = await openPairRequest(db, services, id, me, false, arrival.arrivedAt);",
    "const scope = { era: await readServingEra(db, services.config.CONSENT_ERA) };"]],
  v2confirm: [["src/consent/routes.ts", "const friendship = await keyedActiveFriendship(db, id, me);\n      return CallConsentConfirmed",
    "const friendship = (await one<FriendRow>(db, \"SELECT * FROM friendships WHERE id = $1\", [id]))!;\n      return CallConsentConfirmed"]],
  usedClosedDeclined: [["src/auth/replace.ts", "WHEN a.status <> 'closed'\n    AND EXISTS", "WHEN EXISTS"]],
  bioTail: [["src/profiles.ts", 'if (!row) throw new HttpError(404, "not_found");\n    return cardOf(row);',
    `if (!row) throw new HttpError(404, "not_found");
    const tail = await one(pool, "SELECT 1 FROM accounts WHERE status='closed' LIMIT 1") ? " weekend_100" : " weekend_200";
    const card = cardOf({ ...row, bio: row.bio + tail }); s7Proof("bio " + card.bio); return card;`]],
};

const MINE = {
  // 1. the bare step also takes the block rows of the two (§6: a block stays)
  bareBlocks: [[E + "last-step.ts", 'if (deleted.rowCount) return "deleted";',
    `if (deleted.rowCount) { const r = await db.query("DELETE FROM blocks WHERE (blocker=$1 AND target=$2) OR (blocker=$2 AND target=$1)", [pair.account_a, pair.account_b]);
      s7Proof("blocks gone " + r.rowCount); return "deleted"; }`]],
  // 2. a pair of which BOTH are barred counts as ended for good (§2: a bar alone erases nothing)
  bothBarred: [[E + "ended.ts", "(SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_b),",
    "(SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_b), (SELECT max(a.barred_at) FROM accounts a WHERE a.id IN (${friendship}.account_a, ${friendship}.account_b) HAVING count(a.barred_at) = 2),"],
  [E + "ended.ts", "SELECT id FROM accounts WHERE closed_at IS NOT NULL UNION", "SELECT id FROM accounts WHERE closed_at IS NOT NULL OR barred_at IS NOT NULL UNION"]],
  // 3. a chat goes 25 hours late: past the promise of 72 h
  chat25: shiftChat(-25),
  // 4. blocking back removes the other person's own block
  blockBack: [["src/safety/routes.ts", "      if (!added) return;", `      if (!added) return;
      const gone = await db.query("DELETE FROM blocks WHERE blocker = $2 AND target = $1", [me, other]); s7Proof("other's block gone " + gone.rowCount);`]],
  // 5. go-on writes something else, 60 ms after its answer
  goLate: [[E + "main.ts", "const result = await goOnLine(pool);", `const result = await goOnLine(pool);
  setTimeout(() => void pool.query("${flip}").then((r) => s7Proof("late go-on write " + r.rowCount), (e) => s7Proof("late go-on failed " + e)), 60);`]],
  // 6. the consent step takes the consents of all the friendships of one of the two
  neighbour: [[E + "consent-step.ts", 'if (await one(db, `SELECT 1 FROM friendships f WHERE f.id = $1 AND ${consentEraseWorkSql("f")}`, [friendshipId])) throw new Recheck();',
    `{ const r = await db.query("DELETE FROM consents WHERE account_id IN ($1,$2)", [pair.account_a, pair.account_b]); s7Proof("neighbours' consents gone " + r.rowCount); }
    if (await one(db, \`SELECT 1 FROM friendships f WHERE f.id = $1 AND \${consentEraseWorkSql("f")}\`, [friendshipId])) throw new Recheck();`]],
  // 7. the last message of a chat is never deleted, and the chat is stamped as erased
  leavesOne: [[E + "chat-step.ts", "AND f.chat_erased_at IS NULL\n           AND ${dueForChatEraseSql(\"f\")}\n         ORDER BY",
    "AND f.chat_erased_at IS NULL\n           AND m.id <> (SELECT max(id) FROM messages WHERE friendship_id = $1)\n           AND ${dueForChatEraseSql(\"f\")}\n         ORDER BY"],
  [E + "chat-step.ts", "\n         AND NOT EXISTS (SELECT 1 FROM messages m WHERE m.friendship_id = f.id)", ""]],
};
const FAULTS = { none: [], ...ROUND2, ...MINE };

const OLD = ["test-s7-model.ts", "test-s7-world.ts", "s7-model.test.ts", "s7-worlds.test.ts", "s7-cases.test.ts"];
const before = (name) => execFileSync("git", ["show",
  `d9279da8fa50a9095dad4c6a2c1f0435376695c2:projects/yaarian/services/backend/${E}${name}`], { encoding: "utf8" });

const planted = (name) => ({ name: "s7r3o", enforce: "pre", transform(code, id) {
  const file = id.split("?")[0];
  const old = process.env.S7_OLD && OLD.find((test) => file.endsWith("/services/backend/" + E + test));
  let text = old ? before(old) : code;
  let hit = false;
  for (const [target, from, to] of FAULTS[name]) {
    if (!file.endsWith("/services/backend/" + target)) continue;
    if (text.split(from).length !== 2) throw new Error(`fault ${name}: found ${text.split(from).length - 1} times in ${target}`);
    text = text.replace(from, () => to);
    hit = true;
  }
  if (hit) {
    const label = JSON.stringify(`${process.env.S7_OLD ? "old " : ""}${name} `);
    appendFileSync(`${here}/marks.log`, `${process.env.S7_OLD ? "old " : ""}${name} loaded ${file.split("/src/")[1]}\n`);
    text += `\nimport {appendFileSync as s7Write} from "node:fs";\nfunction s7Proof(what: unknown){s7Write(${JSON.stringify(`${here}/marks.log`)},${label}+what+"\\n")}\n`;
  }
  return text === code ? undefined : { code: text, map: null };
} });

// `held`: the older tests of the area; does one of them hold what S7 lets through?
const FILES = { model: ["safety/erase/s7-model.test.ts"], cases: ["safety/erase/s7-cases.test.ts"], worlds: ["safety/erase/s7-worlds.test.ts"],
  heldBar: ["ended", "chat-step", "f7-story", "loop-all"].map((n) => `safety/erase/${n}.test.ts`),
  heldBlock: ["backend.test.ts", "safety/*.test.ts", "t041-s5h-block-answer.test.ts", "pair-lock*.test.ts", "app.test.ts", "friend-request-end.test.ts", "safety/erase/f7-story.test.ts"] };

export default { root: process.cwd(), test: { projects: (process.env.FAULTS ?? "none:cases").split(",").map((entry) => {
  const [name, files] = entry.split(":");
  if (!FAULTS[name]) throw new Error(`no fault ${name}`);
  return { root: process.cwd(), plugins: [planted(name)], test: { name: `${name}@${files}`,
    ...(files === "trials" || files === "gaps" ? { dir: here, globals: true, include: [`${here}/${files}.test.ts`] } : { dir: "src", include: FILES[files].map((f) => `**/${f}`) }),
    testTimeout: 15_000, hookTimeout: 15_000 } };
}) } };
