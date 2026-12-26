import {fileURLToPath} from 'node:url'
const here=s=>fileURLToPath(new URL(s,import.meta.url))
const id=process.env.PLANT
const faults={
 insertAgain:['safety/routes','VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,','VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN EXISTS(SELECT 1 FROM friendships f WHERE f.removed_at < ${eraseLineSql} AND f.account_a IN ($2,$3) AND f.account_b IN ($2,$3)) THEN NULL ELSE $11 END,$12,'],

 equalOnly:['safety/erase/chat-step','AND ${dueForChatEraseSql("f")}\n         AND NOT EXISTS', 'AND ${dueForChatEraseSql("f").replace(" < ", " <= ")}\n         AND NOT EXISTS'],
 noTx:['safety/erase/chat-step',', transactionTimeoutMs: CHAT_ERASE_BUDGET_MS',''],
 count:['safety/erase/chat-step','AND ${dueForChatEraseSql("f")}`,\n      [friendshipId],\n    );\n    return { deleted,','AND ${dueForChatEraseSql("f").split(" AND ")[0]+")"}`,\n      [friendshipId],\n    );\n    return { deleted,'],
 listOnly:['safety/erase/loop','AND ${dueForChatEraseSql("f")}\n         ORDER BY CASE','AND ${ended} < (SELECT line FROM erase_line WHERE id=1)\n         ORDER BY CASE'],
 askedA:['safety/erase/ended','  (SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_a),\n',''],
 closedB:['safety/erase/ended','  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_b),\n',''],
 askedB:['safety/erase/ended','(SELECT e.asked_at FROM account_erasures e WHERE e.account_id = ${friendship}.account_b)','NULL'],
 closedA:['safety/erase/ended','  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a),\n',''],
 removal:['safety/erase/ended','${friendship}.removed_at,\n  (SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a)','(SELECT a.closed_at FROM accounts a WHERE a.id = ${friendship}.account_a)'],
 reverseGroup:['safety/erase/loop','THEN 0 ELSE 1','THEN 1 ELSE 0'],
 wrongId:['safety/erase/loop','mark.ended, mark.id','mark.ended, ""'],
 reverseTie:['safety/erase/loop','ASC, f.id ASC\n         LIMIT $3','ASC, f.id DESC\n         LIMIT $3'],
 lateRollback:['db','if (performance.now() > deadline) {\n        await rollbackBeforeCommit();','if (performance.now() > deadline) {'],
 afterSet:['db','else await rollbackBeforeCommit();','else markDiscard(error);'],
 wrongCap:['db','statement_timeout = ${rem}','statement_timeout = ${rem+150}'],
 dryMessages:['safety/erase/main','m.friendship_id IN (SELECT id FROM due_pairs)','m.friendship_id NOT IN (SELECT id FROM due_pairs)'],
 dueAdd:['safety/erase/main','count(*)::int FROM pending WHERE is_due','count(*)::int+1 FROM pending WHERE is_due'],
 firstOnly:['safety/erase/loop','AND ${dueForChatEraseSql("f")}\n       ORDER BY ${ended}',"AND ${ended} < (SELECT line FROM erase_line WHERE id=1)\n       ORDER BY ${ended}"],
 finalOnly:['safety/erase/chat-step','AND ${dueForChatEraseSql("f")}\n         AND NOT EXISTS', 'AND ${dueForChatEraseSql("f").replace("<=", "<")}\n         AND NOT EXISTS'],
 commitFirst:['db','await query("COMMIT");','await query("COMMIT");'],
}
export default {root:here('./services/backend'),cacheDir:here('./cache/'+id),test:{fsModuleCache:false,maxWorkers:1,fileParallelism:false,testTimeout:30000,hookTimeout:30000},
plugins:[{name:'plant',enforce:'pre',transform(code,path){
 if(!id)return
 const [file,from,to]=faults[id]
 if(!path.endsWith('/src/'+file+'.ts'))return
 if(code.split(from).length!==2)throw Error('bad replacement '+id)
 const mark='import {appendFileSync as markLoaded} from "node:fs";markLoaded('+JSON.stringify(here('./marks.log'))+','+JSON.stringify(id+' '+file+'\n')+');\n'
 return {code:mark+code.replace(from,()=>to),map:null}
}}]}
