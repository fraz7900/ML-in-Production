it.only("Before the move on a 12-hour-old backup",async()=>{
 await sql("UPDATE erase_line SET line=now()-interval '60 hours'")
 const check=await erase("check"),dry=await erase("dry-run")
 console.log("12h restore",check.lines[0],dry)
 expect(dry.lines[0]).toContain("reason=clock_ahead")
})
it.only("README turn bounds with a single pair and a blocked line",async()=>{
 await seed("limit",1,110)
 await sql(`INSERT INTO messages(id,friendship_id,sender,text,sent_at)
 SELECT 'more'||i, id, account_a,'test',since FROM friendships,generate_series(1,600)i`)
 await sql(`INSERT INTO calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at)
 SELECT 'more'||i,id,account_a,account_b,'declined',since,since FROM friendships,generate_series(1,600)i`)
 await sql(`WITH w AS (INSERT INTO consent_writers(friendship_id,account_id,writer)
 SELECT id,account_a,gen_random_uuid() FROM friendships RETURNING friendship_id,account_id,writer)
 INSERT INTO consent_ops(friendship_id,account_id,writer,op)
 SELECT friendship_id,account_id,writer,gen_random_uuid() FROM w,generate_series(1,601)`)
 await sql("UPDATE erase_line SET line=now()-interval '96 hours'")
 const preview=await erase("dry-run",{erasing:"all"})
 console.log("before",preview)
 expect(preview.lines[1]).toBe("after_go_on:")
 expect(await runEraseCommand(world.pool,["go-on","--yes"],console.log)).toBe(0)
 const words=[]
 const loop=createEraseLoop({pool:world.pool,mode:"all",consentEra:Number((await sql("SELECT era FROM consent_era"))[0].era),warn:w=>words.push(w)})
 const before=performance.now()
 await loop.tick()
 const ms=performance.now()-before
 const counts=async()=> (await sql("select (select count(*)::int from messages) m,(select count(*)::int from calls) c,(select count(*)::int from consent_ops) o"))[0]
 const rest=await counts()
 console.log("after one unmodified tick",ms,rest,words,(await erase("dry-run")).lines)
 expect(words).not.toContain("erase_failed")
 for(const k of ["m","c","o"])expect.soft(601-rest[k],k).toBeLessThanOrEqual(500)
 // Hold advanceLine open, inside the pool statement timeout.
 const holder=await world.pool.connect()
 try{
  await holder.query("BEGIN")
  await holder.query("SELECT line FROM erase_line FOR UPDATE")
  const start=performance.now()
  const running=loop.tick()
  await holder.query("SELECT pg_sleep(10.25)")
  await holder.query("ROLLBACK")
  await running
  console.log("line wait total ms",performance.now()-start,words)
  expect.soft(performance.now()-start).toBeLessThanOrEqual(10000)
 }finally{await holder.query("ROLLBACK"); holder.release();await loop.close()}
})
