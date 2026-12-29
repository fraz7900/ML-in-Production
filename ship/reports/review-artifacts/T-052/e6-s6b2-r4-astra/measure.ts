it.only("one default turn and actual party sizes",async()=>{
 await seed("size",1,94)
 await sql(`INSERT INTO messages(id,friendship_id,sender,text,sent_at)
 SELECT 's'||i,id,account_a,'x',since FROM friendships CROSS JOIN generate_series(1,1050)i`)
 await sql(`INSERT INTO calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at)
 SELECT 'x'||i,id,account_a,account_b,'declined',since,since FROM friendships CROSS JOIN generate_series(1,725)i`)
 const preview=await erase("dry-run",{erasing:"all"})
 const before=await standing()
 const words=[]
 const loop=createEraseLoop({pool:world.pool,mode:"all",consentEra:Number((await sql("SELECT era FROM consent_era"))[0].era),warn:x=>words.push(x)})
 const start=performance.now()
 try {await loop.tick()} finally {await loop.close()}
 const elapsed=performance.now()-start
 const after=await standing()
 console.log({preview,before,after,elapsed,words})
 expect(words).not.toContain("erase_failed")
 expect(before.pairs).toBe(1)
 expect(before.due_messages-after.due_messages).toBeGreaterThan(500)
 expect(before.calls-after.calls).toBeGreaterThan(500)
})
it.only("restore step 3 otherwise ordinary counts",async()=>{
 for(const age of [60,78,168,-1]){
  await sql("UPDATE erase_line SET line=statement_timestamp()-make_interval(hours=>$1)",[age])
  const check=await erase("check")
  const dry=await erase("dry-run")
  console.log({age,check:check.lines[0],dry})
  if(age>72){
   expect(dry.lines[0]).toContain("reason=clock_ahead")
   expect(dry.lines[1]).toBe("after_go_on:")
   expect(await runEraseCommand(world.pool,["go-on","--yes"],console.log)).toBe(0)
   const moved=await erase("dry-run")
   console.log({age,moved})
   expect(moved.lines[0]).toContain("due_chats=")
  }else expect.soft(dry.lines[0],"otherwise ordinary counts, age "+age).toContain("due_chats=")
 }
})
