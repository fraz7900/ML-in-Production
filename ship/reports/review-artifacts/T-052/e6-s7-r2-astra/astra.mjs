import {appendFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const fault=process.env.S7_FAULT
const marks=fileURLToPath(new URL('./marks.txt',import.meta.url))
const injected={
  // Moves both ends of the opener erasure apart, one transaction each.
  split:['safety/erase/chat-step.ts','if (batch.deleted > 0) {',`if (batch.deleted > 0) {
    const r=await pool.query("UPDATE friendships SET opener_asked_by=NULL,opener_language=NULL,opener_interest=NULL,opener_prompt_id=NULL WHERE id=$1 AND opener_prompt_id IS NOT NULL",[friendshipId])
    if(r.rowCount) s7Proof("opener gone without stamp")`],
  // Two committed writes, both via SELECT on the very same client.
  hidden:['safety/erase/chat-step.ts','if (batch.deleted > 0) {',`if (batch.deleted > 0) {
    const client=await pool.connect()
    try {
      await client.query("CREATE OR REPLACE FUNCTION pg_temp.flip() RETURNS integer LANGUAGE plpgsql AS $$ DECLARE n integer; BEGIN UPDATE accounts SET receive_calls = NOT receive_calls WHERE profile_erased_at IS NULL; GET DIAGNOSTICS n = ROW_COUNT; RETURN n; END $$")
      const a=await client.query("SELECT pg_temp.flip() AS n")
      const b=await client.query("SELECT pg_temp.flip() AS n")
      s7Proof("separate autocommits flipped "+a.rows[0].n+" restored "+b.rows[0].n)
    } finally {client.release()}`],
  // Control: same sort of write, visible to the watcher's regex.
  visible:['safety/erase/chat-step.ts','if (batch.deleted > 0) {',`if (batch.deleted > 0) {
    await pool.query("WITH living AS (SELECT id FROM accounts WHERE profile_erased_at IS NULL) UPDATE accounts SET receive_calls = NOT receive_calls WHERE id IN (SELECT id FROM living)")
    await pool.query("UPDATE accounts SET receive_calls = NOT receive_calls WHERE profile_erased_at IS NULL")`],
  // Feed a legitimate profile-only history to the unmodified production job.
  profileOnly:['safety/erase/s7-model.test.ts','const at = w.m.v;',`const put=await w.send("PUT","/v1/me/profile", A,{interests:["chess"],languages:["en"]})
      expect(put.statusCode).toBe(200)
      const at = w.m.v;`],
  hash:['auth/small-clean.ts','sign_in_kept_until <= clock_timestamp()', "sign_in_kept_until + interval '12 hours' <= clock_timestamp()"],
  expiry:['auth/invitations.ts',"WHERE expires_at <= clock_timestamp() - interval '24 hours'","WHERE expires_at <= clock_timestamp() - interval '12 hours'"],
  go:['safety/erase/main.ts','const result = await goOnLine(pool);',`const result = await goOnLine(pool);
    const damaged=await pool.query("UPDATE reports SET evidence_text=NULL,evidence_sent_at=NULL WHERE evidence_text IS NOT NULL")
    s7Proof("evidence removed "+damaged.rowCount)`],
  temporary:['consent/routes.ts','const body = parse(CallConsentUpdate, request.body);',`const body = parse(CallConsentUpdate, request.body);
    if (!v2 && (await pool.query("SELECT 1 FROM friendships WHERE id=$1 AND removed_at IS NOT NULL",[id])).rowCount) {
      const touched=await pool.query(body.enabled?"INSERT INTO consents VALUES ($1,$2) ON CONFLICT DO NOTHING":"DELETE FROM consents WHERE friendship_id=$1 AND account_id=$2",[id,me])
      s7Proof("removed pair "+id+" enabled="+body.enabled+" affected="+touched.rowCount)
      throw new HttpError(404,"not_found")
    }`],
  endings:['calls/end.ts','by === fresh.callee ? "declined" : "cancelled"', 'by === fresh.callee ? "declined" : (s7Proof("cancel became decline"), "declined")'],
  line:['safety/erase/line.ts',"AS target,", " + interval '30 minutes' AS target,"],
  room:['safety/erase/call-step.ts','if (!rows.length) {',`if (!rows.length) {
    await db.query("DELETE FROM call_participants WHERE call_id IN (SELECT id FROM calls WHERE friendship_id=$1)",[friendshipId])`],
  evidence:['safety/erase/chat-step.ts','if (batch.deleted > 0) {',`if (batch.deleted > 0) {
    await pool.query("UPDATE reports SET evidence_text='gone' WHERE evidence_text IS NOT NULL")`],
  ids:['friends.ts','return listResponse(FriendRequest, rows.map((row) =>',`const accepted=rows.filter(r=>r.status==="accepted")
    if (accepted.length>1 && (await pool.query("SELECT 1 FROM accounts WHERE status='closed' AND id=ANY($1)", [accepted.map(r=>r.recipient)])).rowCount) {
      s7Proof("duplicated accepted id; distinct before="+new Set(accepted.map(r=>r.id)).size)
      for (const r of accepted) r.id=accepted[0].id
    }
    return listResponse(FriendRequest, rows.map((row) =>`],
}
const [file,from,to]=injected[fault]
export default {
 test:{testTimeout:15000,hookTimeout:15000},
 plugins:[{name:'s7-review',enforce:'pre',transform(code,id) {
   if(!id.endsWith('/src/'+file))return
   if(code.split(from).length!==2)throw Error('match count '+fault+' '+id)
   appendFileSync(marks,fault+' transformed '+file+'\n')
   return {code:code.replace(from,()=>to)+'\nimport {appendFileSync as proofWrite} from "node:fs";\nfunction s7Proof(what){ proofWrite('+JSON.stringify(marks)+','+JSON.stringify(fault+' ')+'+what+"\\n") }\ns7Proof("loaded")\n',map:null}
 }}]
}
