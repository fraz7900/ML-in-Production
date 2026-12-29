// FAULTS="end:model,bio:worlds": one vitest project each, with the fault planted while a source is loaded (nothing under
// src/ changes). S7_OLD=1 loads the five S7 test files as they were at the start heads, read with git.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { own } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/r2.mjs";

const here = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a";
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


// Independent comparison. Only in-memory transforms. Reuse the round-two stimuli and the builder's extra controls above.
const go = sql=>[[E+"main.ts","const result = await goOnLine(pool);",sql+"\n    const result = await goOnLine(pool);"]];
MINE.replica=go(`const conn=await pool.connect();
 try {
  await conn.query("BEGIN");
  await conn.query("SET LOCAL session_replication_role=replica");
  const r=await conn.query("UPDATE accounts SET receive_calls=NOT receive_calls WHERE profile_erased_at IS NULL");
  await conn.query("COMMIT"); s7Proof("replica changed "+r.rowCount);
 } finally {conn.release()}`);
MINE.micro=go(`await pool.query("UPDATE erase_line SET line=date_trunc('millisecond',line)+interval '900 microseconds'");
 const r=await pool.query("UPDATE erase_line SET line=line-interval '800 microseconds' RETURNING extract(microseconds from line) AS us");
 s7Proof("backward 800 us, now "+r.rows[0].us);`);
MINE.failDO=chat(`try{await pool.query("DO $$ BEGIN ${flip}; COMMIT; ${flip}; COMMIT; RAISE EXCEPTION 'oops'; END $$")}catch(e){s7Proof("failed DO "+e.message)}`);
MINE.queue=chat('const client=await pool.connect();try{await Promise.all([client.query("SELECT pg_sleep(0.01)"),client.query("SELECT 2")])}finally{client.release()}');
const line='export const eraseLineSql = "(SELECT line FROM erase_line WHERE id = 1)";';
for(const [name,h] of [["early","+1"],["late","-1"]]){
 MINE[name]=[[E+"ended.ts",line,line.replace("SELECT line","SELECT line + interval '"+h+" hour'")]];
}
const marks="/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/marks.log";
const plant=(name,old,label)=>({name:"r3",enforce:"pre",transform(code,id){
 const file=id.split("?")[0];
 const previous=old&&OLD.find(test=>file.endsWith("/services/backend/"+E+test));
 let src=previous?before(previous):code;
 let hit=file.endsWith("/watch.test.ts");
 for(const [target,from,to] of MINE[name]){
  if(!file.endsWith("/services/backend/"+target))continue;
  if(src.split(from).length!==2)throw Error(label+" missing/duplicate "+from);
  src=src.replace(from,()=>to);
  if(name==="early"){
   if(src.split("interval '48 hours')").length!==3)throw Error("clock guards");
   src=src.replaceAll("interval '48 hours')","interval '47 hours')");
  }
  hit=true;
 }
 if(hit||previous){
  src+='\nimport {appendFileSync as s7Write} from "node:fs";\nfunction s7Proof(msg){s7Write('+JSON.stringify(marks)+','+JSON.stringify(label+" ")+'+msg+"\\n")}\ns7Proof('+JSON.stringify("loaded "+file.split("/").pop())+');\n';
 }
 return src===code?undefined:{code:src,map:null};
}});
export default {root:process.cwd(),test:{projects:process.env.FAULTS.split(",").map(label=>{
 const [name,files,old]=label.split(":");
 if(!MINE[name])throw Error(label);
 const watch=files==="watch";
 return {root:process.cwd(),plugins:[plant(name,old,label)],test:{name:label.replaceAll(":","@"),
 ...(watch?{dir:here,globals:true,include:["/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/t052-s7r3-a/watch.test.ts"]}:{dir:"src",include:files.split("+").map(f=>"safety/erase/s7-"+f+".test.ts")}),
 testTimeout:60000,hookTimeout:30000}};
})}};

