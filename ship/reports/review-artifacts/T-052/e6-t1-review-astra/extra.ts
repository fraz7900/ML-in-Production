
  it('review replies',async()=>{
    const open=await pair(), gone=await pair(), blocked=await pair(), closed=await pair(), susp=await pair()
    await unfriend(gone.id)
    expect((await people.block(blocked.peer,blocked.viewer)).statusCode).toBe(204)
    expect((await people.send('DELETE','/v1/account',closed.peer)).statusCode).toBe(200)
    await suite.pool.query("UPDATE accounts SET status='suspended' WHERE id=$1",[susp.peer.accountId])
    const list=[
      ['unknown',gone.viewer,newOpaqueId('fshp')],['removed',gone.viewer,gone.id],
      ['blocked',blocked.viewer,blocked.id],['closed',closed.viewer,closed.id],
      ['stranger',await people.person(),open.id],['peerSusp',susp.viewer,susp.id],
      ['ownSusp',susp.peer,susp.id],['ownClosed',closed.peer,closed.id]]
    const all=[]
    for (const route of routes){
      const run=async([label,who,id])=>{
        const start=performance.now(),res=await ask(route,who,id),ms=performance.now()-start
        const {date,...headers}=res.headers
        return {route,label,ms,headers,reply:wire(res)}
      }
      for(let i=0;i<list.length;i+=3)all.push(...await Promise.all(list.slice(i,i+3).map(run)))
    }
    await save(process.env.TRIAL+'-responses',all)
    for(const r of all){
      if(r.label==='ownSusp')expect(r.reply).toEqual([403,'{"error":"suspended"}'])
      else if(r.label==='ownClosed')expect(r.reply).toEqual([401,'{"error":"unauthorized"}'])
      else{
        expect(r.reply).toEqual(missing)
        expect(r.headers).toEqual(all.find(t=>t.route===r.route).headers)
      }
      if(r.route.startsWith('v3'))expect(r.ms).toBeGreaterThan(1950)
    }
    const samples=[]
    for(const [route,n] of [['chat GET',320],['v2 PUT',160],['v1 GET',160]]){
      for(let i=0;i<n+12;i++){
        const t=[]
        for(const j of i%2?[1,0]:[0,1]){
          const [,who,id]=list[j], start=performance.now(), res=await ask(route,who,id)
          t[j]=performance.now()-start
          expect(wire(res)).toEqual(missing)
        }
        if(i>=12)samples.push({route,t})
      }
    }
    await save(process.env.TRIAL+'-pairs',samples)
  },90000)
  it('review missing owner',async()=>{
    const {id,viewer}=await pair()
    await people.whileHeld(async db=>{
      await db.query("DELETE FROM consent_owners WHERE friendship_id=$1 AND account_id=$2",[id,viewer.accountId])
    },()=>ask('v3 GET',viewer,id)).then(r=>console.error('OWNER WAIT',wire(r)))
    expect((await ask('chat GET',viewer,id)).statusCode).toBe(200)
    for(const route of ['v3 GET','v3 PUT','v3 confirm'])console.error('OWNER',route,wire(await ask(route,viewer,id)))
    const r=await suite.pool.query("SELECT removed_at, (SELECT count(*) FROM consent_owners WHERE friendship_id=$1) owners FROM friendships WHERE id=$1",[id])
    expect(r.rows).toEqual([{removed_at:null,owners:'1'}])
  })
  it('review queue one pair',async()=>{
    for(const order of [[2,0,1],[1,0,2],[0,2,1],[2,1,0],[1,2,0],[0,1,2]]){
      const {viewer,peer,id,accounts}=await pair()
      const hold=await suite.pool.connect(), running=[]
      try{
        await hold.query('BEGIN')
        await lockPairKeys(hold,accounts,'exclusive')
        const {rows:[{pid}]}=await hold.query('SELECT pg_backend_pid() pid')
        const start=[()=>people.send('PUT','/v1/friendships/'+id+'/call-consent',viewer,{friendshipId:id,enabled:false}),
          ()=>ask('v3 PUT',peer,id),()=>people.block(peer,viewer)]
        for(const j of order){
          running.push(Promise.resolve(start[j]()))
          for(let k=0;;k++){
            const w=await suite.pool.query("SELECT 1 FROM pg_stat_activity WHERE $1=ANY(pg_blocking_pids(pid))",[pid])
            if(w.rowCount>=running.length)break
            if(k>100)throw Error('no queue '+j)
            await delay(4)
          }
        }
      }finally{await hold.query('ROLLBACK');hold.release()}
      const statuses=(await Promise.all(running)).map(r=>r.statusCode)
      console.error('QUEUE',order,statuses)
      expect(statuses).toEqual(order.map((j,i)=>j===2?204:i>order.indexOf(2)?404:200))
      expect((await suite.pool.query('SELECT 1 FROM consents WHERE friendship_id=$1',[id])).rowCount).toBe(0)
    }
  },30000)
  it('review suspended during key wait',async()=>{
    for(const route of ['v1 PUT','v3 PUT','chat POST','call create']){
      for(const mine of [false,true]){
        const {viewer,peer,id,accounts}=await pair()
        const reply=await people.whileHeld(async db=>{
          await lockPairKeys(db,accounts,'exclusive')
          await db.query("UPDATE accounts SET status='suspended' WHERE id=$1",[(mine?viewer:peer).accountId])
        },()=>ask(route,viewer,id))
        console.error('SUSP WAIT',route,mine,wire(reply))
        expect(wire(reply)).toEqual(mine?[403,'{"error":"suspended"}']:missing)
        const r=await suite.pool.query('SELECT (SELECT count(*) FROM messages WHERE friendship_id=$1) m,(SELECT count(*) FROM calls WHERE friendship_id=$1) c,(SELECT count(*) FROM consent_ops WHERE friendship_id=$1) o',[id])
        expect(r.rows).toEqual([{m:'2',c:'0',o:'0'}])
      }
    }
  })
  it('review reconciliation',async()=>{
    const {reconcileAcceptedCalls,lockCall}=await import('./calls/routes.js')
    const first=await people.friendCall('accepted'), second=await people.friendCall('accepted')
    const ids=[first.id,second.id]
    await suite.pool.query("UPDATE calls SET room_ready_at=NULL, room_retry_at=clock_timestamp()-interval '30 seconds' WHERE id=ANY($1)",[ids])
    const fake=async(error)=>{
      const services={pool:{query:async()=>({rows:[{id:first.id}]}),connect:async()=>{throw error}},config:suite.config}
      await expect(reconcileAcceptedCalls(services)).rejects.toBe(error)
    }
    await fake(new Error('connection'))
    const {HttpError}=await import('./http.js')
    await fake(new HttpError(503,'internal'))
    const services={pool:suite.pool,config:{...suite.config,FRIEND_CALLS_ENABLED:true}, media:idleMedia,delivery:{event:async()=>{}},warnRoomCleanup:()=>{}}
    await people.whileHeld(async db=>{
      await lockPairKeys(db,[first.caller.accountId,first.callee.accountId],'exclusive')
      await db.query('DELETE FROM calls WHERE id=$1',[first.id])
    },()=>reconcileAcceptedCalls(services))
    const r=await suite.pool.query('SELECT room_ready_at IS NOT NULL ready FROM calls WHERE id=$1',[second.id])
    expect(r.rows).toEqual([{ready:true}])
    expect(await lockCall(suite.pool,first.id,undefined,true)).toBeUndefined()
    await expect(lockCall(suite.pool,first.id)).rejects.toMatchObject({status:404})
  })

