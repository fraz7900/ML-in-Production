import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { own } from "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-052/e6-s7-r2-astra/extra.mjs";

const here = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-193-review-opus/data/t052-s7r3-a";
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

const OLD = ["test-s7-model.ts", "test-s7-world.ts", "s7-model.test.ts", "s7-worlds.test.ts", "s7-cases.test.ts"];
const before = (name) => execFileSync("git", ["show",
  `d9279da8fa50a9095dad4c6a2c1f0435376695c2:projects/yaarian/services/backend/${E}${name}`], { encoding: "utf8" });

const planted = (name) => ({ name: "s7fix2", enforce: "pre", transform(code, id) {
  const file = id.split("?")[0];
  const old = name.startsWith('old_') && OLD.find((test) => file.endsWith("/services/backend/" + E + test));
  let text = old ? before(old) : code;
  let hit = false;
  for (const [target, from, to] of MINE[name]) {
    if (!file.endsWith("/services/backend/" + target)) continue;
    if (text.split(from).length !== 2) throw new Error(`fault ${name}: found ${text.split(from).length - 1} times in ${target}`);
    text = text.replace(from, () => to);
    hit = true;
  }
  if (hit || old) {
    appendFileSync(`${here}/marks.log`, `${name} ${file.split("/src/")[1]}\n`);
    text += `\nimport {appendFileSync as s7Write} from "node:fs";\ns7Proof("loaded "+${JSON.stringify(file.split("/src/")[1])});function s7Proof(what){s7Write(${JSON.stringify(`${here}/marks.log`)},${JSON.stringify(name + " ")}+what+"\\n")}\n`;
  }
  return text === code ? undefined : { code: text, map: null };
} });

const sql = 'export const eraseLineSql = "(SELECT line FROM erase_line WHERE id = 1)";'
for(const shift of [1,-1]){
 const edits=[[E+"ended.ts",sql,sql.replace("SELECT line","SELECT line + interval '"+shift+" hour'")]]
 if(shift===1)for(const expr of ["${ended}","${request}.expires_at"]){
 const at=expr+" <= statement_timestamp() - interval '48 hours'"
 edits.push([E+"ended.ts",at,at.replace("48 hours","47 hours")])
 }
 MINE["old_hour"+shift]=MINE["hour"+shift]=edits
}
for(const seed of [38291,7963]) MINE["seed"+seed]=[[E+"s7-model.test.ts","process.env.S7_SEED ? [Number(process.env.S7_SEED)]","true ? ["+seed+"]"]]
const source = (name,files)=>({root:process.cwd(),plugins:[planted(name)],test:{name,dir:"src",include:files.split("+").map(f=>f.includes("/")?f+".test.ts":"safety/erase/s7-"+f+".test.ts"),testTimeout:60000,hookTimeout:30000}})
export default {root:process.cwd(),test:{projects:process.env.FAULTS.split(",").map(entry=>source(...entry.split(":")))}}

