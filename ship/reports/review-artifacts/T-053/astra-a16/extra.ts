  it("A16 populated migration with an older registration in flight",async()=>{
    const fs=await import("node:fs")
    const dir="migrations/"
    const old=await suite.pool.connect(), upgrade=await suite.pool.connect()
    try {
      await old.query("CREATE SCHEMA populated")
      await old.query("SET search_path=populated")
      for(const f of fs.readdirSync(dir).sort().filter(f=>f<"039"&&f.endsWith(".sql"))) await old.query(fs.readFileSync(dir+f,"utf8"))
      await old.query("INSERT INTO accounts(id,handle,terms_version,client_version,declared_adult,install_hash) SELECT 'acct_'||i,'h'||i,'2026-12-16','1.0.0',true,md5(i::text)||md5(i::text) FROM generate_series(1,20000)i")
      await old.query("INSERT INTO invitations(code_hash,expires_at) SELECT md5(i::text)||md5(i::text),now()+interval '1 day' FROM generate_series(1,5000)i")
      await old.query("BEGIN")
      await old.query("SELECT id FROM accounts WHERE install_hash=repeat('0',64)")
      const oldClaim="DELETE FROM invitations WHERE code_hash=md5($1)||md5($1) RETURNING expires_at>clock_timestamp() AS good"
      expect((await old.query(oldClaim,['1'])).rows).toEqual([{good:true}])
      await upgrade.query("SET search_path=populated")
      const pid=(await upgrade.query("SELECT pg_backend_pid() AS n")).rows[0].n
      const applying=upgrade.query(fs.readFileSync(dir+"039_linked_invitations.sql","utf8")).then(()=>true,e=>e.code)
      await expect.poll(async()=> (await old.query("SELECT pg_backend_pid()=ANY(pg_blocking_pids($1)) AS waiting",[pid])).rows[0].waiting).toBe(true)
      await old.query("INSERT INTO accounts(id,handle,terms_version,client_version,declared_adult,install_hash) VALUES('acct_new','new','2026-12-16','1.0.0',true,repeat('0',64))")
      await old.query("COMMIT")
      expect(await applying).toBe(true)
      expect((await old.query("SELECT count(*)::int n FROM invitations WHERE after_account_id IS NULL")).rows).toEqual([{n:4999}])
      expect((await old.query(oldClaim,['2'])).rows).toEqual([{good:true}])
    }finally{await old.query("ROLLBACK");old.release(true);upgrade.release(true)}
  })
  it("A16 lost reply after a successful COMMIT and retry",async()=>{
    const who=await people.person()
    let lost=0
    const losing={connect:async()=>{
      const client=await services.pool.connect()
      return Object.assign(Object.create(client),{query:async(q:any)=>{
        const res=await client.query(q)
        if(q.text==="COMMIT"){lost++;throw Error("A16 reply lost after commit")}
        return res
      },release:()=>client.release(true)})
    }}
    expect(await closeForPerson({...services,pool:losing} as Services,"s1",who.accountId)).toEqual({answer:"unsure"})
    expect(lost).toBe(1)
    expect(await closeForPerson(services,"s1",who.accountId)).toEqual({answer:"already"})
    for(const table of ["staff_log","account_erasures"])expect(await sql("SELECT 1 FROM "+table+" WHERE account_id=$1",[who.accountId])).toHaveLength(1)
  })
  it("A16 same linked code two phones and concurrent close retries",async()=>{
    for(let i=0;i<5;i++){
      const {one}=await twoCodes()
      const both=await Promise.allSettled([use(one),use(one)])
      expect(both.filter(r=>r.status==="rejected")).toMatchObject([{reason:{status:403,code:"invitation_required"}}])
      const winner=both.find(r=>r.status==="fulfilled")!.value.response.accountId
      const answers=await Promise.all([closeForPerson(services,"s1",winner),closeForPerson(services,"s1",winner)])
      expect(answers.map(a=>a.answer).sort()).toEqual(["already","done"])
    }
  })
  it("A16 two keys held in sequence, exact rows and dates on third account",async()=>{
    const {first,one,two}=await twoCodes()
    const second=await join(one)
    await protect(second)
    const db=await suite.pool.connect()
    try {
      await db.query("BEGIN")
      await lockAccountForStatus(db,second.accountId)
      const result=use(two)
      const waiting=async()=> (await db.query("SELECT count(*)::int n FROM pg_locks w JOIN pg_locks g ON g.pid=w.pid AND g.database=w.database AND g.locktype='advisory' AND g.granted AND g.classid=0 AND g.objid=(SELECT lock_seq FROM accounts WHERE id=$1) WHERE w.locktype='advisory' AND NOT w.granted AND w.classid=0 AND w.objid=(SELECT lock_seq FROM accounts WHERE id=$2) AND pg_backend_pid()=ANY(pg_blocking_pids(w.pid))",[first.accountId,second.accountId])).rows[0].n
      await expect.poll(waiting,{timeout:3000}).toBe(1)
      await db.query("UPDATE call_kind_restrictions SET restricted_until=clock_timestamp()+interval '8 days' WHERE account_id=$1",[second.accountId])
      await close(db,second.accountId)
      await db.query("COMMIT")
      const third=(await result).response
      const rows=async(id:string)=>sql("SELECT blocker=$1 AS outgoing,CASE WHEN blocker=$1 THEN target ELSE blocker END peer FROM blocks WHERE blocker=$1 OR target=$1 ORDER BY outgoing",[id])
      expect(await rows(second.accountId)).toHaveLength(2)
      expect(await rows(third.accountId)).toEqual(await rows(second.accountId))
      expect(await sql("SELECT 1 FROM call_kind_restrictions a JOIN call_kind_restrictions b USING(kind,restricted_until) WHERE a.account_id=$1 AND b.account_id=$2",[second.accountId,third.accountId])).toHaveLength(1)
    }finally{await db.query("ROLLBACK");db.release()}
  })
  it("A16 staff close while stopped and recovery on restart",async()=>{
    const calls=[]
    for(const state of ["accepted","ringing"] as const)for(const side of ["caller","callee"] as const){
      const call=await people.friendCall(state)
      calls.push({call,side,state})
    }
    await app.close()
    const states=async()=>Promise.all(calls.map(async({call})=>(await sql("SELECT state FROM calls WHERE id=$1",[call.id]))[0].state))
    for(const {call,side} of calls)await closed(call[side])
    expect(await states()).toEqual(calls.map(c=>c.state))
    const pool=(n:number)=>createAppPool(suite.config.DATABASE_URL,n)
    const fresh={foreground:pool(10),maintenance:pool(3),delivery:pool(6),preAuth:pool(3)}
    pools.push(...Object.values(fresh))
    app=buildApp({config:{...suite.config,CALL_RING_TIMEOUT_SECONDS:60},redisPrefix:suite.redisPrefix,pools:fresh,media:idleMedia,maintenance:true,log:()=>undefined})
    await app.ready()
    const t=Date.now()
    console.log("A16 at ready",await states())
    await expect.poll(states,{timeout:9000}).toEqual(calls.map(c=>EXPECTED[c.state][c.side][1]))
    console.log("A16 recovery ms",Date.now()-t)
  })

