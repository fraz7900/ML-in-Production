
  it('review final terminal read loses the call during a row wait',async()=>{
    const {caller,callee,id,friendshipId}=await people.friendCall('ringing')
    await delay(150)
    const {default:pg}=await import('pg')
    const peopleIds=[caller.accountId,callee.accountId]
    const first=await suite.pool.connect(), erase=await suite.pool.connect()
    const query=pg.Client.prototype.query
    let paused=false, released=false, liveRead=false
    const waitOn=async(holder,part)=>{
      const {rows:[{pid}]}=await holder.query('SELECT pg_backend_pid() AS pid')
      for(let i=0;i<150;i++){
        const w=await suite.pool.query("SELECT query FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid)) AND position($2 in query)>0",[pid,part])
        if(w.rowCount){ console.error('WAIT',w.rows[0].query);return }
        await delay(10)
      }
      throw Error('no wait on '+part)
    }
    pg.Client.prototype.query=function(q,...args){
      if(q?.values?.[0]===id&&q.text.includes('NOT $2::boolean'))liveRead=true
      if(q?.values?.[0]===id&&q.text.includes("state IN ('ended','expired','declined','cancelled') FOR UPDATE")){
        paused=true
        return (async()=>{
          while(!released)await delay(2)
          return query.call(this,q,...args)
        })()
      }
      return query.call(this,q,...args)
    }
    try{
      await first.query('BEGIN')
      await lockPairKeys(first,peopleIds,'exclusive')
      await first.query("UPDATE calls SET state='cancelled' WHERE id=$1",[id])
      await first.query("UPDATE friendships SET removed_at=clock_timestamp()-interval '49 hours' WHERE id=$1",[friendshipId])
      const pending=Promise.resolve(people.action(callee,id,'accept'))
      await waitOn(first,'pg_advisory_xact_lock_shared($1, $2)')
      await first.query('COMMIT')
      for(let i=0;i<300&&!paused;i++)await delay(5)
      expect(paused&&liveRead).toBe(true)
      await erase.query('BEGIN')
      await lockPairKeys(erase,peopleIds,'exclusive')
      expect((await erase.query("DELETE FROM calls WHERE id=$1 AND state='cancelled'",[id])).rowCount).toBe(1)
      released=true
      await waitOn(erase,"state IN ('ended','expired','declined','cancelled') FOR UPDATE")
      await erase.query('COMMIT')
      const result=wire(await pending)
      console.error('AFTER DELETE',result)
      expect(result).toEqual(missing)
    } finally{
      released=true
      pg.Client.prototype.query=query
      await first.query('ROLLBACK')
      await erase.query('ROLLBACK')
      first.release()
      erase.release()
    }
  })
