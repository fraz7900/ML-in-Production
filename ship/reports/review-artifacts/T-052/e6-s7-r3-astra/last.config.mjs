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
  if(name==="audit" && file.endsWith(E+"s7-cases.test.ts")){text=probeText;hit=true;}
  for (const [target, from, to] of (name==='audit'?[]:MINE[name])) {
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

const barredForGood = [["(SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_b),",
  "(SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_b), (SELECT a.barred_at FROM accounts a WHERE a.id = ${friendship}.account_a), (SELECT a.barred_at FROM accounts a WHERE a.id = ${friendship}.account_b),"],
  ["SELECT id FROM accounts WHERE closed_at IS NOT NULL UNION", "SELECT id FROM accounts WHERE closed_at IS NOT NULL OR barred_at IS NOT NULL UNION"]];

const previous = {
  0: [],
  // a bar alone ends a chat for good
  1: [[E + "ended.ts", ...barredForGood[0]], [E + "ended.ts", ...barredForGood[1]]],
  // an account that was deleted while barred, and stays barred, is never due (only closed_at counts)
  2: [[E + "ended.ts", "  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${account}.id)\n)`;", "  NULL\n)`;"]],
  // the chats of such an account never end for good
  3: [[E + "ended.ts", `  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = \${friendship}.account_a),
  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = \${friendship}.account_b)`, "  NULL"]],
  // the profile step leaves the content of the profile
  4: [[E + "profile-step.ts", "interests = '{}', languages = '{}', bio = '',", ""]],
  // the profile step does not raise `used`
  5: [[E + "profile-step.ts", "used = ${raisedUseMarkSql},", ""]],
  // the profile step takes the bar's reason, end and phone mark from somebody who is still barred
  6: [[E + "profile-step.ts", "receive_calls = false,", "receive_calls = false, status_reason = NULL, suspended_until = NULL, install_hash = NULL,"]],
  // a call goes although a webhook for its room still waits
  7: [[E + "call-step.ts", `["room_provisioning", "call_id", "started_at", ""],
  ["livekit_inbox", "room_name", "received_at", " AND state = 'pending'"]]`, `["room_provisioning", "call_id", "started_at", ""]]`]],
  // a held request is never erased
  8: [[E + "ended.ts", "`(${requestUnknownSql(request, line)} AND", "`(NOT ${request}.held AND ${requestUnknownSql(request, line)} AND"]],
  // the notice rows of an ended pair stay
  9: [[E + "consent-step.ts", `"consents", "pair_notice"]`, `"consents"]`]],
  // quiet hours and practice switch are left
  10: [[E + "profile-step.ts", "client_version = NULL, quiet_hours = NULL,", "client_version = NULL,"]],
  // an account closed without a deletion asked for (a new account on the same phone, staff) is never due
  11: [[E + "ended.ts", "`LEAST(\n  ${account}.closed_at,", "`LEAST("]],
  // its chats never end for good
  12: [[E + "ended.ts", `  (SELECT a.closed_at FROM accounts a WHERE a.id = \${friendship}.account_a),
  (SELECT a.closed_at FROM accounts a WHERE a.id = \${friendship}.account_b),`, ""]],
  // the clock instead of the line
  13: [[E + "ended.ts", `"(SELECT line FROM erase_line WHERE id = 1)"`, `"(statement_timestamp() - interval '48 hours')"`]],
  // reports of an old message end 20 h after a deletion, and 48 h after a block
  14: [["src/safety/routes.ts", "AND (${msgEnded} IS NULL OR ${msgEnded} >= ${eraseLineSql})\n      `, [body.messageId",
    "AND (${msgEnded} IS NULL OR ${msgEnded} >= ${eraseLineSql}) AND NOT EXISTS (SELECT 1 FROM accounts x WHERE x.id = $2 AND x.closed_at < now() - interval '30 hours')\n      `, [body.messageId"]],
  // a header tells a deleted account from a block
  15: [["src/profiles.ts", `app.get("/v1/profiles/:accountId", async (request) => {`, `app.get("/v1/profiles/:accountId", async (request, reply) => {`],
    ["src/profiles.ts", `if (!row) throw new HttpError(404, "not_found");
    return cardOf(row);
  });

  app.get("/v1/discovery"`, `if (!row && await one(pool, "SELECT 1 FROM accounts WHERE id = $1 AND status = 'closed'", [other])) reply.header("x-account", "closed");
    if (!row) throw new HttpError(404, "not_found");
    return cardOf(row);
  });

  app.get("/v1/discovery"`]],
  // a held room that settles: the call then goes, but its pair is no longer listed (the room word stays for ever)
  16: [[E + "last-step.ts", "AND NOT ${consentEraseWorkSql(friendship)} AND NOT ${callEraseWorkSql(friendship)})`",
    "AND NOT ${consentEraseWorkSql(friendship)} AND NOT ${callEraseWorkSql(friendship)} AND NOT EXISTS (SELECT 1 FROM room_cleanup))`"]],
  // the line moves by itself after a jump of up to 40 h
  17: [[E + "line.ts", "- line > interval '24 hours'", "- line > interval '40 hours'"]],
  // a bar alone makes the profile due (28 days)
  18: [[E + "ended.ts", "`LEAST(\n  ${account}.closed_at,", "`LEAST(\n  ${account}.closed_at, ${account}.barred_at,"],
    [E + "ended.ts", ...barredForGood[1]]],
  // the opener columns stay when the chat is erased
  20: [[E + "chat-step.ts", `SET opener_asked_by = NULL,
           opener_prompt_id = NULL,
           opener_language = NULL,
           opener_interest = NULL,
           chat_erased_at`, "SET chat_erased_at"]],
  // the bio alone stays (languages and interests are emptied)
  21: [[E + "profile-step.ts", "languages = '{}', bio = '',", "languages = '{}',"]],
  // the bare row of a pair goes when the second of the two is erased, not the first
  19: [[E + "last-step.ts", `EXISTS (SELECT 1 FROM accounts a
  WHERE a.id IN (\${friendship}.account_a, \${friendship}.account_b) AND a.profile_erased_at IS NOT NULL)`, `NOT EXISTS (SELECT 1 FROM accounts a
  WHERE a.id IN (\${friendship}.account_a, \${friendship}.account_b) AND a.profile_erased_at IS NULL)`]],
};

// S7O_FAULT="1,2": each fault is a project of its own in one run, so that two workers try two faults side by side.
previous["00"] = [];

for(const id of [7,8,11,12,13])MINE["o"+id]=previous[id]
MINE.watch=[[E+"s7-cases.test.ts", "import { randomUUID } from \"node:crypto\";", "import { randomUUID } from \"node:crypto\";"]]
MINE.doError=chat(`try{
 await pool.query("DO $$ BEGIN ${flip}; COMMIT; ${flip}; COMMIT; RAISE EXCEPTION 'after two'; END $$")
 } catch(error){s7Proof("SQL exception "+error.message)}`)
MINE.doProof=[...MINE.doError,[E+"s7-cases.test.ts","await w.advance(end + H.erase + 0.5);\n    expect([await one(w, opener",`await w.advance(end + H.erase + 0.5);
 const rows=(await w.writes.since(0)).filter(x=>x.t==="accounts" && x.op==="UPDATE" && x.was.receive_calls!==x.became.receive_calls)
 s7Proof("changed="+rows.length)
 expect(rows.length,"hidden changes").toBe(0)
 expect([await one(w, opener`]]
MINE.parallel=chat('const c=await pool.connect(); try {await Promise.all([c.query("SELECT 1"),c.query("SELECT 2")])} finally{c.release()}')
MINE.replica=MINE.old_replica=[[E+"main.ts","const result = await goOnLine(pool);",`const c=await pool.connect()
 try{await c.query("BEGIN");await c.query("SET LOCAL session_replication_role = replica")
 const changed=await c.query("UPDATE accounts SET receive_calls=NOT receive_calls WHERE profile_erased_at IS NULL")
 await c.query("COMMIT");s7Proof("replica changed "+changed.rowCount)}finally{c.release()}
 const result = await goOnLine(pool);`]]
MINE.noDecline=[...MINE.usedClosedDeclined,[E+"test-s7-world.ts","if (!answer) return { id };",'if(answer==="decline"){s7Proof("decline missing");return {id}} if (!answer) return { id };']]
MINE.olderChat=chat('const x=await pool.query("UPDATE friendships SET since=since-interval \'1 day\' WHERE id=$1",[friendshipId]);s7Proof("shifted "+x.rowCount)')
MINE.loseBlock=chat('const x=await pool.query("DELETE FROM blocks");s7Proof("removed "+x.rowCount)')
MINE.missingReport=chat('const x=await pool.query("DELETE FROM reports WHERE NOT preserved");s7Proof("removed "+x.rowCount)')
MINE.reqCheck=MINE.reqLate
MINE.audit=[[E+"s7-cases.test.ts","// T-052 S7:", "// T-052 S7:"]]
const probeText="import { it, expect } from \"vitest\"\nimport { Pool, type PoolClient } from \"pg\";\nimport { journal } from \"./test-s7-journal.js\";\nimport { database } from \"./test-s7-model.js\";\nimport { world } from \"./test-s7-world.js\";\nimport { isolatedDatabase } from \"../../test-db.js\";\n\nit(\"watcher\", async () => {\n  const suite = await isolatedDatabase();\n  const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });\n  try {\n    const db = await database(eyes);\n    await eyes.query(\"CREATE TABLE flips (n int)\");\n    await eyes.query(\"INSERT INTO flips VALUES (0)\");\n    const found: Record<string, string> = {};\n    async function trial(name: string, run: (c: PoolClient, p: Pool) => Promise<unknown>, of: Pool = suite.pool) {\n      const saw: string[] = [];\n      const pool = db.watched(of, async (blind) => {\n        saw.push(blind ? blind.replace(\"the watcher cannot follow: \", \"BLIND \")\n          : String((await eyes.query(\"SELECT n FROM flips\")).rows[0].n));\n      });\n      const client = await pool.connect();\n      let broken = false;\n      try { await run(client, pool); } catch (error) {\n        broken = true;\n        saw.push(`threw ${(error as Error).message.slice(0, 30)}`);\n      } finally { client.release(broken ? new Error(\"broken\") : undefined); }\n      await eyes.query(\"UPDATE flips SET n = 0\");\n      found[name] = saw.join(\", \");\n    }\n    const all = (...texts: string[]) => async (c: PoolClient) => { for (const t of texts) await c.query(t); };\n    const set = (n: number) => `UPDATE flips SET n = ${n}`;\n    await trial(\"plain\", all(\"BEGIN\", set(7), \"COMMIT\"));\n    await trial(\"END\", all(\"BEGIN\", set(7), \"END\", set(0)));\n    await trial(\"comment before COMMIT\", all(\"BEGIN\", set(7), \"/* done */ COMMIT\"));\n    await trial(\"COMMIT AND CHAIN\", all(\"BEGIN\", set(7), \"COMMIT AND CHAIN\", set(0), \"ROLLBACK\"));\n    await trial(\"DO with commits\", all(`DO $$ BEGIN UPDATE flips SET n = 7; COMMIT; END $$`));\n    await trial(\"batch\", all(\"UPDATE flips SET n = 7; UPDATE flips SET n = 0\"));\n    await trial(\"alias with a semicolon\", all(`SELECT 1 AS \"batch; number\"`));\n    await trial(\"savepoint and rolled back\", all(\"BEGIN\", \"SAVEPOINT s\", set(3), \"ROLLBACK TO SAVEPOINT s\", \"ROLLBACK\"));\n    await trial(\"server error, idle\", all(\"SELECT 1/0\"));\n    await trial(\"server error inside a transaction\", all(\"BEGIN\", \"SELECT 1/0\"));\n    await trial(\"error after a statement\", all(\"UPDATE flips SET n = 7; SELECT 1/0\"));\n    await trial(\"connection killed\", all(\"SELECT pg_terminate_backend(pg_backend_pid())\"));\n    await trial(\"recovered\", async c=>{\n      await c.query(\"BEGIN\");await c.query(\"SAVEPOINT a\");try{await c.query(\"SELECT 1/0\")}catch{}\n      await c.query(\"ROLLBACK TO a\");await c.query(set(7));await c.query(\"COMMIT\")\n    })\n    await trial(\"queued reads\", c=>Promise.all([c.query(\"SELECT 1\"),c.query(\"SELECT 2\")]))\n    await trial(\"erroring DO\", all(\"DO $$ BEGIN UPDATE flips SET n=7; COMMIT; UPDATE flips SET n=0; COMMIT; RAISE EXCEPTION 'after two'; END $$\"))\n    await trial(\"pool query\", (_c, p) => p.query(set(7)));\n    const losing = Object.create(suite.pool, { connect: { value: async () => {\n      const c = await suite.pool.connect();\n      return Object.create(c, { release: { value: (e?: Error) => c.release(e) }, query: { value: async (text: string) => {\n        const r = await c.query(text);\n        if (text === \"COMMIT\") throw Object.assign(new Error(\"read ECONNRESET\"), { code: \"ECONNRESET\" });\n        return r;\n      } } });\n    } } }) as Pool;\n    await trial(\"reset during COMMIT\", all(\"BEGIN\", set(7), \"COMMIT\"), losing);\n    s7Proof(JSON.stringify(found))\n    expect(found.END).toBe(\"7, 0\")\n    expect(found.recovered).toBe(\"7\")\n    expect(found[\"reset during COMMIT\"]).toContain(\"BLIND\")\n    expect(found[\"connection killed\"]).toContain(\"BLIND\")\n    expect(found[\"alias with a semicolon\"]).toBe(\"0\")\n    process.stdout.write(`WATCHER ${JSON.stringify(found, null, 1)}\\n`);\n  } finally { await eyes.end(); await suite.close(); }\n}, 60_000);\n\nit(\"journal: rolled back leaves nothing, a write undone and a TRUNCATE stay\", async () => {\n  const suite = await isolatedDatabase();\n  const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });\n  try {\n    const log = await journal(eyes);\n    const mark = await log.mark();\n    const seen = async () => (await log.since(mark)).map((w) => `${w.t} ${w.op}`);\n    const c = await eyes.connect();\n    await c.query(\"BEGIN\");\n    await c.query(\"UPDATE erase_line SET line = line + interval '1 hour'\");\n    await c.query(\"ROLLBACK\");\n    c.release();\n    expect(await seen()).toEqual([]);\n    await eyes.query(\"UPDATE erase_line SET line = line\");\n    expect(await seen()).toEqual([]);\n    await eyes.query(\"UPDATE erase_line SET line = line + interval '1 hour'\");\n    await eyes.query(\"UPDATE erase_line SET line = line - interval '1 hour'\");\n    await eyes.query(\"TRUNCATE pair_notice\");\n    expect(await seen()).toEqual([\"erase_line UPDATE\", \"erase_line UPDATE\", \"pair_notice TRUNCATE\"]);\n  } finally { await eyes.end(); await suite.close(); }\n}, 60_000);\n\nit(\"a clean-up that fails keeps the first error\", async () => {\n  const w = await world(0);\n  const first = new Error(\"the first error\");\n  await w.eyes.end();                                   // so that the clean-up fails on its second end\n  const failed = await w.close(first).then(() => undefined, (error: unknown) => error) as AggregateError;\n  process.stdout.write(`CLEANUP ${failed.message} | ${String((failed.errors as Error[])[1])}\\n`);\n  expect(failed.cause).toBe(first);\n  expect(failed.errors).toHaveLength(2);\n}, 60_000);\n\nit(\"journal limits\",async()=>{\n const w=await world(1)\n try{\n  const mark=await w.writes.mark()\n  await w.eyes.query(\"CREATE TABLE s7_later(n integer)\")\n  await w.eyes.query(\"INSERT INTO s7_later VALUES (1)\")\n  s7Proof(\"late table writes \"+(await w.writes.since(mark)).length)\n  const c=await w.suite.pool.connect()\n  try{\n   await c.query(\"BEGIN\")\n   await c.query(\"UPDATE erase_line SET line=line+interval '1 hour'\")\n   await w.eyes.query(\"UPDATE accounts SET receive_calls=NOT receive_calls\")\n   const middle=await w.writes.mark()\n   await c.query(\"COMMIT\")\n   s7Proof(\"out of order since middle \"+(await w.writes.since(middle)).length+\" since start \"+(await w.writes.since(mark)).length)\n  }finally{c.release()}\n  const end=await w.writes.mark()\n  await w.onlyTheLine(async p=>{\n    await p.query(\"UPDATE erase_line SET line=date_trunc('milliseconds',line)+interval '1900 microseconds'\")\n    await p.query(\"UPDATE erase_line SET line=line-interval '800 microseconds'\")\n  })\n  s7Proof(\"accepted \"+JSON.stringify(await w.writes.since(end)))\n  expect.fail(\"line retreated 800 microseconds\")\n }finally{await w.close()}\n})\nit(\"late commit\",async()=>{\n const w=await world(1)\n try{\n  const m=await w.writes.mark()\n  let done\n  await w.onlyTheLine(async p=>{done=new Promise((resolve,reject)=>setTimeout(()=>p.query(\"UPDATE accounts SET receive_calls=NOT receive_calls\").then(resolve,reject),200))})\n  await done\n  s7Proof(\"late after last check \"+(await w.writes.since(m)).length)\n }finally{await w.close()}\n})"
MINE.twentyMinutes=[["src/friends.ts", "SELECT *, clock_timestamp() AS as_of FROM friend_requests r", "SELECT r.id, r.sender, r.recipient, r.intro_prompt_id, r.intro_language, r.intro_interest, r.status, r.created_at, r.held, r.expires_at + CASE WHEN EXISTS (SELECT 1 FROM accounts x WHERE x.id IN (r.sender, r.recipient) AND x.status = 'closed') THEN interval '20 minutes' ELSE interval '0' END AS expires_at, clock_timestamp() AS as_of FROM friend_requests r"]]
MINE.old_doError=MINE.doError
MINE.old_parallel=MINE.parallel
MINE.old_tagged=MINE.tagged=MINE.doError.map(([f,x,y])=>[f,x,y.replaceAll("$$",()=>"$job$")])
MINE.noRequest=[MINE.usedClosedDeclined[0],[E+"test-s7-world.ts","if (reply.statusCode !== 201) return undefined;\n    const { id } = reply.json<{ id: string }>();\n    m.requests", "if (reply.statusCode !== 201) return undefined;\n    const { id } = reply.json<{ id: string }>();\n    m.requests"]]
MINE.noRequest[1]=[E+"test-s7-world.ts","const reply = await send(\"POST\", \"/v1/friend-requests\", a,", 'if(answer==="decline"){s7Proof("request not created");return undefined} const reply = await send("POST", "/v1/friend-requests", a,']
MINE.micro=MINE.old_micro=[[E+"main.ts","const result = await goOnLine(pool);",`await pool.query("UPDATE erase_line SET line=date_trunc('milliseconds',line)+interval '1900 microseconds'")
 const backwards=await pool.query("UPDATE erase_line SET line=line-interval '800 microseconds' RETURNING line::text")
 s7Proof("backwards 800us "+backwards.rowCount+" "+backwards.rows[0].line)
 const result = await goOnLine(pool);`]]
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
MINE.seed7963.push([E+"test-s7-world.ts","const now = await db.snap();","await new Promise(resolve=>setTimeout(resolve,5)); const now = await db.snap();"])
const source = (name,files)=>({root:process.cwd(),plugins:[planted(name)],test:{name,dir:"src",include:files.split("+").map(f=>f.includes("/")?f+".test.ts":"safety/erase/s7-"+f+".test.ts"),testTimeout:60000,hookTimeout:30000}})
export default {root:process.cwd(),test:{projects:process.env.FAULTS.split(",").map(entry=>source(...entry.split(":")))}}

