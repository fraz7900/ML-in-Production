  // The wrapper runs every statement on a real connection, then exposes the gap before the next.
  function observed(after) {
    return { connect: async () => {
      const db = await suite.pool.connect();
      return { release: error => db.release(error), query: async (text, values) => {
        const result = await db.query(text, values);
        await after(db, text, result);
        return result;
      } };
    }};
  }

  // Use a schema-local STABLE statement_timestamp() and SET LOCAL on this one connection.
  // Do not change the host clock, the erase line, end time, or implementation under test.
  async function clockStep(id, afterStatement) {
    await sql(`CREATE FUNCTION statement_timestamp() RETURNS timestamptz LANGUAGE sql STABLE AS
      $$ SELECT pg_catalog.statement_timestamp() + current_setting('review.delta')::interval $$`);
    const seen = [];
    const pool = observed(async (db,text,result) => {
      if (text === "BEGIN") {
        await db.query("SELECT set_config('search_path',quote_ident(current_schema())||',pg_catalog',true)");
        await db.query("SET LOCAL review.delta = '0 hours'");
      }
      if (text.includes("statement_timestamp()") || text.includes("DELETE FROM") || text.includes("UPDATE friendships")) {
        seen.push([text.trim().split("\n")[0].slice(0,32),result.rowCount]);
        if (text.includes(afterStatement)) {
          await db.query("SET LOCAL review.delta = '-2 hours'");
          const d = await db.query("SELECT statement_timestamp() - pg_catalog.statement_timestamp() = interval '-2 hours' AS moved");
          expect(d.rows[0].moved).toBe(true);
          seen.push("clock moved back 2h");
        }
      }
    });
    let result;
    try { result = await eraseConsentStep(pool,id,await era()); }
    catch(error) { result = {status:"rolled back",message:String(error)}; }
    expect(seen).toContain("clock moved back 2h");
    const report = {afterStatement, seen, result, counts:await counts(id), work:await work(id)};
    process.stdout.write(JSON.stringify(report)+"\n");
    return report;
  }

  it.each(["DELETE FROM consent_owners","DELETE FROM consents","DELETE FROM pair_notice","SELECT 1 WHERE EXISTS"])("Astra clock retreat after %s never reports a partial group as complete", async marker => {
    const {id,b} = await pair();
    expect((await people.send("DELETE","/v1/account",b)).statusCode).toBe(200);
    await age(b);
    await lineNow("-48 hours");
    const before = await everything(id);
    expect(await counts(id)).toEqual([0,0,2,2,1]);
    const r = await clockStep(id,marker);
    const unchanged = JSON.stringify(before)===JSON.stringify(await everything(id));
    const retry = await drain(id);
    process.stdout.write(JSON.stringify({unchanged,retry,remaining:await work(id)})+"\n");
    expect(await work(id)).toBe(false);
    expect({unchanged,done:["nothing_left","erased"].includes(r.result.status)}).toEqual({unchanged:true,done:false});
  });

  it("Astra late recheck protects each delete after the clock retreats before owners",async()=>{
    const {id}=await pair();
    await end(id);
    const before=await everything(id);
    await clockStep(id,"DELETE FROM consent_writers");
    expect(await everything(id)).toEqual(before);
  });

  it("Astra unrelated lock chain cannot satisfy inOrder",async()=>{
    const other=await isolatedDatabase();
    try {
      const x=await other.pool.connect(), y=await other.pool.connect(), z=await other.pool.connect();
      let second,third;
      try {
        await Promise.all([x,y,z].map(c=>c.query("BEGIN")));
        const lock=c=>c.query("LOCK TABLE pair_notice IN ACCESS EXCLUSIVE MODE");
        await lock(x);
        second=lock(y);
        const waiting=async()=>Number((await sql("SELECT count(*) n FROM pg_stat_activity WHERE application_name=$1 AND cardinality(pg_blocking_pids(pid))>0",[other.redisPrefix]))[0].n);
        await expect.poll(waiting).toBe(1);
        third=lock(z);
        await expect.poll(waiting).toBe(2);
        expect(await chained(),"all three connections belong to a different schema").toBe(0);
      } finally {
        await x.query("ROLLBACK"); await second; await y.query("ROLLBACK"); await third; await z.query("ROLLBACK");
        x.release();y.release();z.release();
      }
    } finally {await other.close();}
  });

  it("Astra mixed idle and busy writers always remove operations first",async()=>{
    const {id,keys}=await pair();
    await fill(id,keys,5,1);
    await end(id);
    const first=await step(id);
    expect([first,await counts(id)]).toEqual([{status:"deleted_batch",deleted:2},[0,10,2,2,1]]);
  });

  it("Astra outer alias t has the same semantics as f",async()=>{
    const {id}=await endedPair();
    const answer=await sql(`SELECT ${consentEraseWorkSql("t")} AS work FROM friendships t WHERE t.id=$1`,[id])
      .catch(e=>({code:e.code,message:e.message}));
    expect(answer).toEqual([{work:true}]);
  });

  it("Astra restart at equal then higher era after S4",async()=>{
    const {id}=await endedPair();
    await gone(id);
    expect(await enforceEraBarrier(suite.pool,1)).toEqual({era:1,reset:false});
    expect(await work(id)).toBe(false);
    expect(await enforceEraBarrier(suite.pool,2)).toEqual({era:2,reset:true});
    const after=await sql("SELECT consent_generation_a,consent_generation_b FROM friendships WHERE id=$1",[id]);
    process.stdout.write(JSON.stringify({after,counts:await counts(id),work:await work(id)})+"\n");
    expect(await work(id)).toBe(false);
  });

  it("Astra old and new rows for identical accounts stay independent",async()=>{
    const {id,keys}=await endedPair();
    const next="fshp_second";
    await sql("INSERT INTO friendships (id,account_a,account_b,since) SELECT $1,account_a,account_b,clock_timestamp() FROM friendships WHERE id=$2",[next,id]);
    await fill(next,keys);
    const copy=await everything(next);
    expect((await step(next)).status).toBe("not_due");
    await gone(id);
    expect(await everything(next)).toEqual(copy);
  });

  it("Astra interruption after each statement and replay after each commit",async()=>{
    const {id}=await endedPair();
    for(const target of ["consent_ops","consent_writers","final"]) {
      const before=await everything(id);
      expect(await work(id)).toBe(true);
      for(let stop=1;stop<60;stop++) {
        let n=0, hit="";
        const pool=observed(async(db,text)=>{
          if(++n!==stop) return;
          hit=text.trim().slice(0,38);
          if(text==="BEGIN") await db.query("ROLLBACK");
          throw Error("interruption");
        });
        await expect(eraseConsentStep(pool,id,await era())).rejects.toThrow("interruption");
        process.stdout.write(target+" "+stop+" "+hit+"\n");
        if(hit==="COMMIT") break;
        expect(await everything(id)).toEqual(before);
        expect(await work(id)).toBe(true);
      }
      expect(await work(id)).toBe(target!=="final");
    }
    expect((await step(id)).status).toBe("nothing_left");
  });

  it("Astra old PUTs before and after, recheck on release, late receipt, sweeps and delivery",async()=>{
    const {warmEligibleFriendships}=await import("../../consent/routes.js");
    const {findNoticePairs}=await import("../../consent/notice.js");
    const {friendshipPushEligible}=await import("../../delivery.js");
    const delivery=new Delivery(undefined);
    const services={pool:suite.pool,config:suite.config,delivery};
    const output=vi.spyOn(delivery,"event");
    const push=vi.spyOn(delivery,"standard");
    for(const version of ["v1","v2"]){
      const {a,b,id,keys}=await pair();
      const path="/"+version+"/friendships/"+id+"/call-consent";
      const confirm="/v2/friendships/"+id+"/call-consent";
      const receipt=(await people.send("GET",confirm,a)).json().receipt;
      expect(receipt).toBeTruthy();
      const put=()=>people.send("PUT",path,a,{friendshipId:id,enabled:false});
      const denied=await people.whileHeld(db=>lockPairKeys(db,keys,"exclusive"),put,async()=>{await end(id)});
      expect(denied.statusCode).toBe(404);
      const erased=await people.whileHeld(db=>db.query(friendshipRow,[id]),()=>step(id),async()=>{
        expect((await put()).statusCode).toBe(404);
        expect((await people.send("POST",confirm+"/confirm",a,{receipt})).statusCode).toBe(404);
        expect((await enforceEraBarrier(suite.pool,1)).reset).toBe(false);
      });
      expect(erased.status).toBe("erased");
      expect((await put()).statusCode).toBe(404);
      expect((await people.send("POST",confirm+"/confirm",a,{receipt})).statusCode).toBe(404);
      await warmEligibleFriendships(services);
      await runNoticeJob(services,id);
      expect(await findNoticePairs(suite.pool)).not.toContain(id);
      expect(await friendshipPushEligible(suite.pool,id,a.accountId,b.accountId,true,suite.config.warmup)).toBe(false);
      expect(await work(id)).toBe(false);
    }
    expect(output).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  });

