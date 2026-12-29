// FAULTS="end:model,bio:worlds": one vitest project each, with the fault planted while a source is loaded (nothing under
// src/ changes). S7_OLD=1 loads the five S7 test files as they were at the start heads, read with git.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { own } from "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/extra.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const E = "src/safety/erase/";
const chat = (body) => [[E + "chat-step.ts", "if (batch.deleted > 0) {", "if (batch.deleted > 0) {\n" + body]];
const removed = 'SELECT 1 FROM friendships WHERE id=$1 AND removed_at IS NOT NULL';
const insert = "INSERT INTO consents VALUES ($1,$2) ON CONFLICT DO NOTHING";
const erase = "DELETE FROM consents WHERE friendship_id=$1 AND account_id=$2";
const route = (body) => [["src/consent/routes.ts", "const body = parse(CallConsentUpdate, request.body);",
  `const body = parse(CallConsentUpdate, request.body);
    if ((await pool.query("${removed}",[id])).rowCount) {
      ${body}
    }`]];
const flip = "UPDATE accounts SET receive_calls=NOT receive_calls WHERE profile_erased_at IS NULL";
const late = (get, put, wait) => [
  ...(get ? [["src/consent/v3.ts", "const writer = parse(ConsentNonce, request.headers[CONSENT_WRITER_HEADER]);",
    `const writer = parse(ConsentNonce, request.headers[CONSENT_WRITER_HEADER]);
    if ((await pool.query("${removed}",[id])).rowCount) {
      await sleep(${wait}); await pool.query("${get}",[id,me]); throw new HttpError(404,"not_found"); }`]] : []),
  ["src/consent/v3.ts", "requireSame(update.friendshipId, id);", `requireSame(update.friendshipId, id);
    if (${get ? "update.enabled && " : ""}(await pool.query("${removed}",[id])).rowCount) {
      await sleep(${wait}); await pool.query(${put},[id,me]); throw new HttpError(404,"not_found"); }`]];

const MINE = {
  ...own,
  delay: late(undefined, `update.enabled?"${insert}":"${erase}"`, 1400),
  overlap: late(insert, `"${erase}"`, 900),
  undone: route(`await pool.query("${insert}",[id,me]); await pool.query("${erase}",[id,me]);`),
  rolledBack: route(`const c = await pool.connect();
      try { await c.query("BEGIN"); await c.query("${insert}",[id,me]); await c.query("ROLLBACK"); } finally { c.release(); }`),
  chain: chat(`const c = await pool.connect();
    try { await c.query("BEGIN"); await c.query("${flip}"); await c.query("COMMIT AND CHAIN");
      await c.query("${flip}"); await c.query("COMMIT"); } finally { c.release(); }`),
  // Opus, round 2
  laterClosed: [[E + "ended.ts", "`LEAST(\n  ${account}.closed_at,", "`COALESCE(\n  ${account}.closed_at,"]],
  latestEnd: [[E + "ended.ts", "export const endedForGoodAtSql = (friendship: string): string => `LEAST(",
    "export const endedForGoodAtSql = (friendship: string): string => `GREATEST("]],
  v3confirm: [["src/consent/v3.ts",
    "const { scope } = await openPairRequest(db, services, id, me, false, arrival.arrivedAt);",
    "const scope = { era: await readServingEra(db, services.config.CONSENT_ERA) };"]],
  v2confirm: [["src/consent/routes.ts",
    "const friendship = await keyedActiveFriendship(db, id, me);\n      return CallConsentConfirmed",
    "const friendship = (await one<FriendRow>(db, \"SELECT * FROM friendships WHERE id = $1\", [id]))!;\n      return CallConsentConfirmed"]],
  usedClosedDeclined: [["src/auth/replace.ts", "WHEN a.status <> 'closed'\n    AND EXISTS", "WHEN EXISTS"]],
  // Beside Astra's `bio`: the stored bio stays and a tail differs, so that only the word border can see it.
  bioTail: [["src/profiles.ts", 'if (!row) throw new HttpError(404, "not_found");\n    return cardOf(row);',
    `if (!row) throw new HttpError(404, "not_found");
    const tail = await one(pool, "SELECT 1 FROM accounts WHERE status='closed' LIMIT 1") ? " weekend_100" : " weekend_200";
    const card = cardOf({ ...row, bio: row.bio + tail });
    s7Proof("actual bio " + card.bio);
    return card;`]],
  none: [],
};

// Repair 3: the faults of Astra's third round. S7_OLD=1 is now the S7e head before this repair.
const line = "const result = await goOnLine(pool);";
const replica = `const c = await pool.connect();
  try { await c.query("BEGIN"); await c.query("SET LOCAL session_replication_role = replica");
    const changed = await c.query("${flip}"); await c.query("COMMIT"); s7Proof("replica changed " + changed.rowCount);
  } finally { c.release(); }`;
const micro = (us) => [[E + "main.ts", line, `await pool.query("UPDATE erase_line SET line=date_trunc('milliseconds',line)+interval '1900 microseconds'");
  const back = await pool.query("UPDATE erase_line SET line=line-interval '${us} microseconds' RETURNING line::text");
  s7Proof("back ${us}us " + back.rows[0].line);
  ${line}`]];
Object.assign(MINE, {
  doError: chat(`try {
    await pool.query("DO $$ BEGIN ${flip}; COMMIT; ${flip}; COMMIT; RAISE EXCEPTION 'after two'; END $$");
  } catch (error) { s7Proof("SQL exception " + error.message); }`),
  replica: [[E + "main.ts", line, `${replica}\n  ${line}`]],
  replicaProbe: route(replica),
  micro800: micro(800),
  micro1: micro(1),
  noRequest: [...MINE.usedClosedDeclined, [E + "test-s7-world.ts", 'const reply = await send("POST", "/v1/friend-requests", a,',
    'if (answer === "decline") { s7Proof("request not created"); return undefined; }\n    const reply = await send("POST", "/v1/friend-requests", a,']],
  noDecline: [...MINE.usedClosedDeclined, [E + "test-s7-world.ts", "if (!answer) return { id };",
    'if (answer === "decline") { s7Proof("decline missing"); return { id }; }\n    if (!answer) return { id };']],
  // Not a fault: it says every time a connection gets a second query while the first runs, in a healthy run.
  two: [[E + "test-s7-model.ts", "if (!first) await blind(",
    'if (!first && (s7Proof("TWO " + String(new Error().stack).split("\\n").slice(2, 7).join(" | ")), true)) await blind(']],
});

// Repair 4: queries that overlap on one connection (queued, normal and control are Astra's), and move without replica.
const bad = "INSERT INTO file_bytes(file_id,bytes) VALUES ('s7_missing','a')";
const failDo = `DO $$ BEGIN PERFORM pg_sleep(0.15); ${flip}; COMMIT; ${flip}; COMMIT; RAISE EXCEPTION 'after two'; END $$`;
const code = '.then(() => "ok", (error) => error.code)';
const held = (inner) => chat(`const c = await pool.connect();
  try { ${inner} } finally { c.release(); }`);
const behindCommit = (fails, second) => held(`await c.query("BEGIN");
  ${fails ? `await c.query(${JSON.stringify(bad)});` : ""}
  const first = c.query("COMMIT")${code};
  const second = c.query(${JSON.stringify(second)})${code};
  s7Proof(JSON.stringify(await Promise.all([first, second])));`);
const givenBack = (through) => chat(`const c = await pool.connect();
  await c.query("BEGIN"); await c.query(${JSON.stringify(bad)});
  const first = c.query("COMMIT")${code};
  c.release();
  ${through === "pool" ? `const second = pool.query(${JSON.stringify(failDo)})${code};
  s7Proof(JSON.stringify(await Promise.all([first, second])));`
    : `const d = await pool.connect();
  try { const second = d.query(${JSON.stringify(failDo)})${code};
    s7Proof("same connection " + (d.processID === c.processID) + JSON.stringify(await Promise.all([first, second])));
  } finally { d.release(); }`}`);
Object.assign(MINE, {
  queued: behindCommit(true, failDo),
  normal: behindCommit(false, failDo),
  control: behindCommit(true, "SELECT 1"),
  look: held(`const first = c.query("SELECT 1");
    await new Promise((resolve) => c.connection.once("readyForQuery", resolve));
    await c.query("SELECT 2"); await first; s7Proof("sent during the look");`),
  two: MINE.two,
  twoSelects: held(`await Promise.all([c.query("SELECT 1"), c.query("SELECT 2")]); s7Proof("both answered");`),
  early: givenBack("connect"),
  earlyPool: givenBack("pool"),
  noReplica: [[E + "test-s7-model.ts", 'await db.query("SET LOCAL session_replication_role = replica");',
    's7Proof("no replica line");']],
});

const OLD = ["test-s7-journal.ts", "test-s7-model.ts", "test-s7-world.ts", "s7-model.test.ts", "s7-worlds.test.ts",
  "s7-cases.test.ts"];
const before = (name) => execFileSync("git", ["show",
  `f6ddaec046fe1002442951395773ca0adb1993f9:projects/yaarian/services/backend/${E}${name}`], { encoding: "utf8" });

const planted = (name) => ({ name: "s7fix2", enforce: "pre", transform(code, id) {
  const file = id.split("?")[0];
  const old = process.env.S7_OLD && OLD.find((test) => file.endsWith("/services/backend/" + E + test));
  let text = old ? before(old) : code;
  let hit = false;
  for (const [target, from, to] of MINE[name]) {
    if (!file.endsWith("/services/backend/" + target)) continue;
    if (text.split(from).length !== 2) throw new Error(`fault ${name}: found ${text.split(from).length - 1} times in ${target}`);
    text = text.replace(from, () => to);
    hit = true;
  }
  if (hit) {
    process.stderr.write(`LOADED ${name} ${file.split("/src/")[1]}\n`);
    text += `\nfunction s7Proof(what){process.stderr.write(${JSON.stringify(`MARK ${name} `)}+what+"\\n")}\n`;
  }
  return text === code ? undefined : { code: text, map: null };
} });

export default { root: process.cwd(), test: { fsModuleCache: false, projects: process.env.FAULTS.split(",").map((entry) => {
  const [name, files] = entry.split(":");
  if (!MINE[name]) throw new Error(`no fault ${name}`);
  const watch = files === "watch";
  return { root: process.cwd(), plugins: [planted(name)], test: { name: `${name}@${files}`,
    ...(watch ? { dir: here, globals: true, include: [`${here}/watch.test.ts`] }
      : { dir: "src", include: [`safety/erase/s7-${files}.test.ts`] }),
    testTimeout: 60_000, hookTimeout: 30_000 } };
}) } };
