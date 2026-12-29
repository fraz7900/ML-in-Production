// Opus, closing look (S7 round 4). RUN="new:doHeld:cases,old:doHeld:cases": one vitest project each. "old" loads the S7
// test files as they were at 87863a844 (read with git show), "new" as they are. A fault changes a source only while it
// loads; marks.log proves that it was loaded and what it did. Nothing under src/ is written.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const E = "src/safety/erase/";
const flip = "UPDATE accounts SET receive_calls = NOT receive_calls WHERE profile_erased_at IS NULL";
const ins = "INSERT INTO consents VALUES ($1,$2) ON CONFLICT DO NOTHING";
const del = "DELETE FROM consents WHERE friendship_id=$1 AND account_id=$2";
const gone = "SELECT 1 FROM friendships WHERE id=$1 AND removed_at IS NOT NULL";

const chat = (body) => [[E + "chat-step.ts", "if (batch.deleted > 0) {", `if (batch.deleted > 0) {\n${body}`]];
const goOn = (body) => [[E + "main.ts", "const result = await goOnLine(pool);",
  `${body}\n  const result = await goOnLine(pool);`]];
const route = (body) => [["src/consent/routes.ts", "const body = parse(CallConsentUpdate, request.body);",
  `const body = parse(CallConsentUpdate, request.body);
    if ((await pool.query("${gone}",[id])).rowCount) {\n${body}\n}`]];
const inReplica = (body) => `{ const c = await pool.connect();
  try { await c.query("BEGIN"); await c.query("SET LOCAL session_replication_role = replica");
    ${body}
    await c.query("COMMIT"); } finally { c.release(); } }`;
const usedClosedDeclined = [["src/auth/replace.ts", "WHEN a.status <> 'closed'\n    AND EXISTS", "WHEN EXISTS"]];

const FAULTS = {
  none: [],
  // ---- 2190, mine: on a held connection, tagged body, fails by a division and not by RAISE
  doHeld: chat(`const c = await pool.connect();
    try { await c.query("DO $x$ BEGIN ${flip}; COMMIT; ${flip}; COMMIT; PERFORM 1/0; END $x$"); }
    catch (error) { s7Proof("held DO failed: " + error.message); } finally { c.release(); }`),
  // a CALL, not a DO
  callRaise: chat(`await pool.query("CREATE OR REPLACE PROCEDURE s7_twice() LANGUAGE plpgsql AS $p$ BEGIN ${flip}; COMMIT; ${flip}; COMMIT; RAISE EXCEPTION 'call after two'; END $p$");
    try { await pool.query("CALL s7_twice()"); } catch (error) { s7Proof("CALL failed: " + error.message); }`),
  // ---- 2191, mine: written and put back inside ONE replica transaction
  replicaGoOn: goOn(inReplica(`const a = await c.query("${flip}"); const b = await c.query("${flip}");
    s7Proof("replica go-on " + a.rowCount + "/" + b.rowCount);`)),
  replicaConsent: route(inReplica(`const a = await c.query("${ins}", [id, me]); const b = await c.query("${del}", [id, me]);
    s7Proof("replica consent " + a.rowCount + "/" + b.rowCount);`)),
  // the clock: another connection of the app writes and puts back while the time moves
  clockNeighbour: [[E + "test-s7-world.ts", "await db.move(hours);",
    `await db.move(hours); await suite.pool.query("${flip}"); await suite.pool.query("${flip}"); s7Proof("neighbour wrote");`]],
  // the move itself writes something that is no time
  moveWrites: [[E + "test-s7-model.ts", "expect(rest(await snap(db)), \"moving time",
    `await db.query("${flip}"); s7Proof("move wrote");\n      expect(rest(await snap(db)), "moving time`]],
  // the move forgets replica mode: at the old head the journal said so
  moveNoReplica: [[E + "test-s7-model.ts", 'await db.query("SET LOCAL session_replication_role = replica");',
    's7Proof("move without replica");']],
  // the proposed repair of F-T-052-2201: exempt only when it is replica mode too; alone (green) and with the fault (red)
  exemptBoth: [[E + "test-s7-journal.ts", "IF current_setting('s7.moving', true) = 'on' THEN",
    "IF current_setting('s7.moving', true) = 'on' AND current_setting('session_replication_role') = 'replica' THEN"]],
  exemptBothFault: [[E + "test-s7-journal.ts", "IF current_setting('s7.moving', true) = 'on' THEN",
    "IF current_setting('s7.moving', true) = 'on' AND current_setting('session_replication_role') = 'replica' THEN"],
    [E + "test-s7-model.ts", 'await db.query("SET LOCAL session_replication_role = replica");', 's7Proof("move without replica");']],
  // ---- 2165, mine: the line as it is, one microsecond back, no rounding first
  microPlain: goOn(`{ const r = await pool.query("UPDATE erase_line SET line = line - interval '1 microsecond' RETURNING line::text");
    s7Proof("one microsecond back " + r.rows[0].line); }`),
  // forward and back again in one transaction
  microPair: goOn(`{ const c = await pool.connect(); try { await c.query("BEGIN");
    await c.query("UPDATE erase_line SET line = date_trunc('milliseconds', line) + interval '1 millisecond'");
    await c.query("UPDATE erase_line SET line = line + interval '900 microseconds'");
    const r = await c.query("UPDATE erase_line SET line = line - interval '3 microseconds' RETURNING line::text");
    await c.query("COMMIT"); s7Proof("forward and 3 us back " + r.rows[0].line); } finally { c.release(); } }`),
  // ---- 2194, mine: the request is cancelled and not declined, under the job that gets the mark wrong
  cancelled: [...usedClosedDeclined, [E + "test-s7-world.ts", "if (!answer) return { id };",
    'if (answer === "decline") { answer = "cancel"; s7Proof("cancelled instead"); }\n    if (!answer) return { id };']],
  // ---- earlier strengths, from the lists of the passes before
  usedClosedDeclined,
  chain: chat(`{ const c = await pool.connect();
    try { await c.query("BEGIN"); await c.query("${flip}"); await c.query("COMMIT AND CHAIN");
      await c.query("${flip}"); await c.query("COMMIT"); s7Proof("chained"); } finally { c.release(); } }`),
  goBack: goOn(`s7Proof("rewound " + (await pool.query("UPDATE erase_line SET line = line - interval '48 hours'")).rowCount);`),
  undone: route(`await pool.query("${ins}", [id, me]); await pool.query("${del}", [id, me]); s7Proof("undone");`),
  bio: [["src/profiles.ts", 'if (!row) throw new HttpError(404, "not_found");\n    return cardOf(row);',
    `if (!row) throw new HttpError(404, "not_found");
    const bio = await one(pool, "SELECT 1 FROM accounts WHERE status='closed' LIMIT 1") ? "weekend_100" : "weekend_200";
    s7Proof("bio " + bio);
    return cardOf({ ...row, bio });`]],
  profileLate: [[E + "ended.ts", "interval '672 hours'", "interval '673 hours'"]],
  latestEnd: [[E + "ended.ts", "export const endedForGoodAtSql = (friendship: string): string => `LEAST(",
    "export const endedForGoodAtSql = (friendship: string): string => `GREATEST("]],
};

const S7 = ["test-s7-journal.ts", "test-s7-model.ts", "test-s7-world.ts", "s7-model.test.ts", "s7-worlds.test.ts",
  "s7-cases.test.ts"];
const before = (name) => execFileSync("git", ["show",
  `87863a8449e4d0b6095a4a6455e3e1e8fcc6475a:projects/yaarian/services/backend/${E}${name}`], { encoding: "utf8" });

const plant = (age, name) => ({ name: `s7r4-${age}-${name}`, enforce: "pre", transform(code, id) {
  const file = id.split("?")[0];
  const old = age === "old" && S7.find((test) => file.endsWith(`/services/backend/${E}${test}`));
  let text = old ? before(old) : code;
  let hit = false;
  for (const [target, from, to] of FAULTS[name]) {
    if (!file.endsWith(`/services/backend/${target}`)) continue;
    const found = text.split(from).length - 1;
    if (found !== 1) throw new Error(`fault ${name}: found ${found} times in ${target}`);
    text = text.replace(from, () => to);
    hit = true;
  }
  const mark = `${age}:${name} `;
  if (hit || old) appendFileSync(`${here}/marks.log`, `${mark}loaded ${file.split("/src/")[1]}${old ? " (old text)" : ""}\n`);
  if (hit) {
    text += `\nimport { appendFileSync as s7Write } from "node:fs";\nfunction s7Proof(what) { s7Write(${
      JSON.stringify(`${here}/marks.log`)}, ${JSON.stringify(mark)} + what + "\\n"); }\n`;
  }
  return text === code ? undefined : { code: text, map: null };
} });

export default { root: process.cwd(), test: { projects: process.env.RUN.split(",").map((entry) => {
  const [age, name, files] = entry.split(":");
  if (!FAULTS[name] || !["old", "new"].includes(age)) throw new Error(`no such run ${entry}`);
  return { root: process.cwd(), plugins: [plant(age, name)], test: { name: `${age}-${name}-${files}`,
    ...(files === "unit" ? { dir: here, include: [`${here}/unit.test.ts`], env: { S7_AGE: age } }
      : { dir: "src", include: [`safety/erase/s7-${files}.test.ts`] }),
    testTimeout: 60_000, hookTimeout: 30_000 } };
}) } };
