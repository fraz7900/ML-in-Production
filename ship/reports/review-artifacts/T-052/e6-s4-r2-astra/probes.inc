const finalRead = "SELECT 1 FROM friendships f WHERE f.id = $1 AND (EXISTS";
  const traced = (handler) => ({connect: async () => {
    const c = await suite.pool.connect();
    return {release:c.release.bind(c), query:(s,v)=>handler(c,s,v)};
  }});
  it("A2 clock or line toggles between statements", async () => {
    const markers = ["DELETE FROM consent_ops", "DELETE FROM consent_writers", "DELETE FROM consent_owners",
      "DELETE FROM consents", "DELETE FROM pair_notice", "UPDATE friendships f SET"];
    const tally = {};
    for (const kind of ["clock","line"]) {
      const {id} = await pair();
      await end(id);
      await lineNow("-48 hours");
      await sql("UPDATE friendships SET warmed_up_at = since WHERE id=$1",[id]);
      const before = await everything(id);
      for (let mask=63; mask>=0; --mask) {
        let hit = 0, reads = 0;
        const p = traced(async (c,s,v)=>{
          const i = markers.findIndex(m=>s.includes(m));
          if (i >= 0) {
            hit |= 1<<i;
            const back = !!(mask & (1<<i));
            if (kind==="line") await lineNow(back ? "-50 hours" : "-48 hours");
            else if (back) s = s.replaceAll("statement_timestamp()", "(statement_timestamp() - interval '2 hours')");
          }
          if(s.startsWith(finalRead)) {
            ++reads;
            await lineNow("-48 hours");
          }
          return c.query(s,v);
        });
        const r = await eraseConsentStep(p,id,await era());
        expect([hit,reads]).toEqual([63,1]);
        expect(r.status,kind+mask).toBe(mask & 60 ? "not_due" : "erased");
        if (mask & 60) expect(await everything(id)).toEqual(before);
        else expect(await work(id)).toBe(false);
        tally[r.status]=(tally[r.status]||0)+1;
        if (!(mask & 60)) break;
      }
    }
    console.log("A2 final masks",tally);
  });
  it("A2 batch oscillation and recovery", async () => {
    const {id,keys} = await pair();
    await fill(id,keys,2,1);
    await end(id);
    const flip = (markers) => traced((c,s,v)=>c.query(markers.some(m=>s.includes(m)) ?
      s.replaceAll("statement_timestamp()","(statement_timestamp() - interval '2 hours')") : s,v));
    const ops = "DELETE FROM consent_ops", writers = "DELETE FROM consent_writers", owners = "DELETE FROM consent_owners";
    const before = await everything(id);
    await expect(eraseConsentStep(flip([ops,writers]),id,await era())).rejects.toMatchObject({code:"23503"});
    expect(await everything(id)).toEqual(before);
    expect(await eraseConsentStep(flip([ops,writers,owners]),id,await era())).toEqual({status:"not_due",deleted:0});
    expect(await everything(id)).toEqual(before);
    expect(await eraseConsentStep(flip([ops]),id,await era())).toEqual({status:"deleted_batch",deleted:2});
    expect(await counts(id)).toEqual([2,2,2,2,1]);
    expect(await drain(id)).toEqual([["deleted_batch",2],["deleted_batch",2],["erased",0]]);
    expect(await work(id)).toBe(false);
  });
  it("A2 empty cost, aliases and shared deadline", async () => {
    const {id} = await endedPair();
    for (const alias of ["f","t","e","o","a","friendships","consent_erase_row2"]) {
      expect(await sql("SELECT "+consentEraseWorkSql(alias)+" AS work FROM friendships "+alias+" WHERE "+alias+".id=$1",[id])).toEqual([{work:true}]);
    }
    await expect(sql("SELECT "+consentEraseWorkSql("consent_erase_row")+" FROM friendships consent_erase_row WHERE consent_erase_row.id=$1",[id])).rejects.toMatchObject({code:"42703"});
    while((await step(id)).status==="deleted_batch") {}
    const {id:other} = await endedPair();
    const before = await everything(other);
    const times=[], full=[];
    let last;
    const p=traced(async(c,s,v)=>{
      const t=performance.now();
      const result=await c.query(s,v);
      if(s.startsWith(finalRead)) {last=s; times.push(performance.now()-t)}
      return result;
    });
    const n=await era();
    for (let i=0;i<30;i++){
      const start=performance.now();
      const r=await eraseConsentStep(p,id,n);
      full.push(performance.now()-start);
      expect(r.status).toBe("nothing_left");
    }
    expect(times.length).toBe(30);
    expect(Math.max(...full)).toBeLessThan(1000);
    const stats=a=>[a.sort((x,y)=>x-y)[15],a[29]];
    console.log("A2 empty read and full median/max ms",stats(times),stats(full));
    console.log((await sql("EXPLAIN (ANALYZE,BUFFERS) "+last,[id])).map(r=>r["QUERY PLAN"]).join("\n"));
    expect(await everything(other)).toEqual(before);
    const fresh=await pair();
    await end(fresh.id);
    const saved=await everything(fresh.id);
    let cap=0;
    const slow=traced(async(c,s,v)=>{
      if(s.includes("UPDATE friendships f SET")) await c.query("SELECT pg_sleep(0.52)");
      if(s.startsWith(finalRead)) {
        cap=parseInt((await c.query("SHOW statement_timeout")).rows[0].statement_timeout);
        await c.query("SELECT pg_sleep(0.65)");
      }
      return c.query(s,v);
    });
    await expect(eraseConsentStep(slow,fresh.id,n)).rejects.toMatchObject({code:"57014"});
    console.log("A2 remaining ms at recheck",cap);
    expect(cap).toBeGreaterThan(0); expect(cap).toBeLessThan(500);
    expect(await everything(fresh.id)).toEqual(saved);
    await gone(fresh.id);
  });
  it("A2 chain requires both edges", async () => {
    const {id}=await pair();
    const [h,f,s]=await Promise.all([suite.pool.connect(),suite.pool.connect(),suite.pool.connect()]);
    let first,second;
    try {
      for(const c of [h,f,s]) await c.query("BEGIN");
      await h.query(friendshipRow,[id]);
      await f.query(noticeRow,[id]);
      first=f.query(friendshipRow,[id]);
      await expect.poll(async()=> (await sql("SELECT $1 = ANY(pg_blocking_pids($2)) AS b",[h.processID,f.processID]))[0].b).toBe(true);
      expect(await chained(h.processID,f.processID,s.processID)).toBe(0);
      second=s.query(noticeRow,[id]);
      await expect.poll(()=>chained(h.processID,f.processID,s.processID)).toBe(1);
      expect(await chained(s.processID,f.processID,s.processID)).toBe(0);
    } finally {
      await h.query("ROLLBACK"); await first; await f.query("ROLLBACK"); await second; await s.query("ROLLBACK");
      for(const c of [h,f,s]) c.release();
    }
  });
  it("A2 unrelated extra checkout on same pool", async () => {
    const {id}=await pair();
    let extra;
    const first=()=>transact(suite.pool,async db=>{
      await db.query(noticeRow,[id]);
      await db.query(friendshipRow,[id]);
    });
    const second=async()=>{
      const actual=await suite.pool.connect();
      setTimeout(()=>{extra=transact(suite.pool,db=>{
        console.log("A2 distinct second and extra",actual.processID,db.processID);
        actual.release();
        return db.query(noticeRow,[id]);
      })},15);
      return "did not wait";
    };
    const r=await inOrder(friendshipRow,[id],first,second).catch(e=>e.message);
    await extra;
    console.log("A2 same pool",r);
    expect(Array.isArray(r)).toBe(false);
  });
