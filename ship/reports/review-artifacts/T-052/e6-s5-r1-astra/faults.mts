export const changes={
 "lineOnly": [
  "${ended} <= statement_timestamp() - interval '48 hours'",
  "TRUE",
  "uses both",
  "ended"
 ],
 "clockOnly": [
  "${ended} < ${eraseLineSql} AND ",
  "",
  "uses both",
  "ended"
 ],
 "barred": [
  "const ended = endedForGoodAtSql(friendship);",
  "const ended = `LEAST(${endedForGoodAtSql(friendship)}, (SELECT min(barred_at) FROM accounts WHERE id IN (f.account_a,f.account_b)))`;",
  "suspended pair",
  "ended"
 ],
 "kind": [
  " AND c.kind = 'friend'",
  "",
  "only this pair"
 ],
 "cleanup": [
  "  AND NOT EXISTS (SELECT 1 FROM room_cleanup WHERE call_id = c.id)",
  "",
  "outstanding room"
 ],
 "provision": [
  "  AND NOT EXISTS (SELECT 1 FROM room_provisioning WHERE call_id = c.id)",
  "",
  "outstanding room"
 ],
 "inbox": [
  "  AND NOT EXISTS (SELECT 1 FROM livekit_inbox WHERE room_name = c.id AND state = 'pending')",
  "",
  "outstanding room"
 ],
 "order": [
  "        await db.query(`DELETE FROM ${participants} WHERE call_id = ANY($2) AND ${due}`, values);\n        const deleted = await db.query(`DELETE FROM ${calls} c WHERE c.id = ANY($2) AND ${due} AND ${ready}`, values);",
  "        const deleted = await db.query(`DELETE FROM ${calls} c WHERE c.id = ANY($2) AND ${due} AND ${ready}`, values);\n        await db.query(`DELETE FROM ${participants} WHERE call_id = ANY($2) AND ${due}`, values);",
  "takes 50"
 ],
 "participantDue": [
  "        await db.query(`DELETE FROM ${participants} WHERE call_id = ANY($2) AND ${due}`, values);",
  "        await db.query(`DELETE FROM ${participants} WHERE call_id = ANY($2) AND $1::text IS NOT NULL`, values);",
  "before deleting any participant"
 ],
 "callDue": [
  "        const deleted = await db.query(`DELETE FROM ${calls} c WHERE c.id = ANY($2) AND ${due} AND ${ready}`, values);",
  "        const deleted = await db.query(`DELETE FROM ${calls} c WHERE c.id = ANY($2) AND $1::text IS NOT NULL AND ${ready}`, values);",
  "handles line"
 ],
 "retry": [
  "ATTEMPTS = 2",
  "ATTEMPTS = 1",
  "handles 40P01"
 ],
 "pair": [
  "        if (!await lockErasePair(db, friendshipId)) return result(\"nothing_left\");",
  "",
  "only this pair"
 ],
 "staleInbox": [
  "        const deleted = await db.query(`DELETE FROM ${calls} c WHERE c.id = ANY($2) AND ${due} AND ${ready}`, values);",
  "        const deleted = await db.query(`DELETE FROM ${calls} c WHERE c.id = ANY($2) AND ${due}`, values);",
  ""
 ],
 "ringing": [
  "'declined', 'cancelled'",
  "'declined', 'cancelled', 'ringing'",
  "outstanding room"
 ],
 "size": [
  "BATCH_SIZE = 50",
  "BATCH_SIZE = 51",
  "takes 50"
 ],
 "fake23503": [
  "(error.constraint === \"room_cleanup_call_id_fkey\" || error.constraint === \"room_provisioning_call_id_fkey\")",
  "true",
  ""
 ]
}
export const plugin=()=>({
 name:'single-scratch-fault',enforce:'pre',
 transform(code,id){
 const fault=process.env.S5_PLANT
 if(!fault)return
 const [from,to,,file='call-step']=changes[fault]
 if(!id.endsWith('/safety/erase/'+file+'.ts'))return
 if(!from||code.split(from).length!==2)throw new Error('expected one match for '+fault)
 return code.replace(from,to)+'\nconsole.log('+JSON.stringify('LOADED '+fault+' '+file+' '+JSON.stringify([from,to]))+')\n'
 }
})
