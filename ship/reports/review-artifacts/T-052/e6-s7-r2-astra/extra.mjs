const e="src/safety/erase/"
const chat=(body)=>[[e+"chat-step.ts","if (batch.deleted > 0) {","if (batch.deleted > 0) {\n"+body]]
const flip="UPDATE accounts SET receive_calls=NOT receive_calls WHERE profile_erased_at IS NULL"
const shiftRequest=h=>[[e+"ended.ts","${requestUnknownSql(request, line)} AND ${request}.expires_at <= statement_timestamp() - interval '48 hours'", 
  "${request}.expires_at < ${line} + interval '"+h+" hour' AND ${request}.expires_at <= statement_timestamp() - interval '"+(48-h)+" hours'"]]
const shiftChat=h=>[[e+"ended.ts","${ended} < ${line} AND ${ended} <= statement_timestamp() - interval '48 hours'",
  "${ended} < ${line} + interval '"+h+" hour' AND ${ended} <= statement_timestamp() - interval '"+(48-h)+" hours'"]]
const profile=h=>[[e+"ended.ts","interval '672 hours'","interval '"+(672-h)+" hours'"]]
const hash=h=>[["src/auth/small-clean.ts","sign_in_kept_until <= clock_timestamp()","sign_in_kept_until <= clock_timestamp() + interval '"+h+" hour'"]]
const code=h=>[["src/auth/invitations.ts","WHERE expires_at <= clock_timestamp() - interval '24 hours'","WHERE expires_at <= clock_timestamp() - interval '"+(24-h)+" hours'"]]
export const own={
  end:chat(`const c=await pool.connect()
    try {await c.query("BEGIN")
      const x=await c.query("${flip}")
      const done=await c.query("END")
      const y=await c.query("${flip}")
      s7Proof(done.command+" affected "+x.rowCount+" restored "+y.rowCount)
    } finally {c.release()}`),
  batch:chat('await pool.query("SELECT 1; SELECT 2")'),
  alias:chat('await pool.query(\'SELECT 1 AS "batch; number"\')'),
  goBack:[[e+"main.ts","const result = await goOnLine(pool);",`const rewind=await pool.query("UPDATE erase_line SET line=line-interval '48 hours'")
    s7Proof("line rewound "+rewind.rowCount)
    const result = await goOnLine(pool);`]],
  slow:[["src/consent/v3.ts","if (timing) await untilRelease({ deadline: timing });",`if (timing) await untilRelease({ deadline: timing });
    if(timing && request.method==="PUT" && _reply.statusCode===404){
      const b=request.body as any
      const me=await viewer(pool,request)
      const r=await pool.query(b.enabled?"INSERT INTO consents VALUES ($1,$2) ON CONFLICT DO NOTHING":"DELETE FROM consents WHERE friendship_id=$1 AND account_id=$2",[b.friendshipId,me])
      s7Proof("onSend "+b.friendshipId+" "+b.enabled+" "+r.rowCount)
    }`]],
  report:[["src/safety/routes.ts","await rate.check(\"reports\", me);",`await rate.check("reports", me);
    if(body.messageId && body.category==="spam_or_scam"){
      const changed=await pool.query("UPDATE reports SET evidence_text='overwritten' WHERE evidence_text IS NOT NULL AND category='spam_or_scam'")
      s7Proof("overwrote prior report copies "+changed.rowCount)
    }`]],
  bio:[["src/profiles.ts",'if (!row) throw new HttpError(404, "not_found");\n    return cardOf(row);',`if (!row) throw new HttpError(404, "not_found");
    const bio=await one(pool,"SELECT 1 FROM accounts WHERE status='closed' LIMIT 1")?"weekend_100":"weekend_200"
    const card=cardOf({...row,bio})
    s7Proof("actual bio "+card.bio)
    return card;`]],
  savedBar:[[e+"ended.ts","${account}.closed_at,","\u0024{account}.closed_at, CASE WHEN ${account}.profile_set THEN ${account}.barred_at END,"],
    [e+"ended.ts","SELECT id FROM accounts WHERE closed_at IS NOT NULL UNION","SELECT id FROM accounts WHERE closed_at IS NOT NULL OR (barred_at IS NOT NULL AND profile_set) UNION"]],
  decline:[["src/auth/replace.ts","WHEN a.status <> 'closed'","WHEN FALSE AND a.status <> 'closed'"]],
  promote:[[e+"request-step.ts","SET used = ${raisedUseMarkSql}","SET used = 'reached'"]],
  chatEarly:shiftChat(1), chatLate:shiftChat(-1), reqEarly:shiftRequest(1), reqLate:shiftRequest(-1),
  profileEarly:profile(1),profileLate:profile(-1),hashEarly:hash(1),hashLate:hash(-1),codeEarly:code(1),codeLate:code(-1)
}
own.savedControl=[...own.savedBar,[e+"s7-cases.test.ts","for (const who of [A, E])", "await w.profile(E); for (const who of [A, E])"]]
own.slowControl=[...own.slow,[e+"test-s7-world.ts","later.push(send(...of));","valid(await send(...of));"]]
own.reportControl=[...own.report,[e+"test-s7-world.ts","is.set(table, was.get(table)!);",`if(table==="reports") {for(const key of is.get(table).keys()) if(!was.get(table).has(key)) is.get(table).delete(key)} else is.set(table, was.get(table)!);`]]
own.bioControl=[...own.bio,[e+"s7-worlds.test.ts","const what = \`\${method}",'expect(reply.body).not.toContain("weekend_100"); const what = \`\${method}']]
