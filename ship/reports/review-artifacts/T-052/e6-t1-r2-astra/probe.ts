
  const putOff = (v, viewer, id) => people.send("PUT", "/"+v+"/friendships/"+id+"/call-consent", viewer,
    {friendshipId:id, enabled:false, ...(v==="v3"?{writer:randomUUID(),op:randomUUID(),writeSeq:1,base:0,era:1}:{})});
  const keySql = "pg_advisory_xact_lock_shared($1, $2)";
  async function underKey(accounts, op) {
    const tx = await suite.pool.connect();
    try {
      await tx.query("BEGIN");
      await lockPairKeys(tx,accounts,"exclusive");
      return await op(tx);
    } finally { await tx.query("ROLLBACK"); tx.release(); }
  }
  const erase = async(tx,id,gone) => {
    expect((await tx.query("UPDATE friendships SET removed_at = now() - interval '50 hours' WHERE id=$1",[id])).rowCount).toBe(1);
    for (const table of ["consent_ops","consent_writers","consents","consent_owners","pair_notice","messages"]) {
      const {rowCount}=await tx.query("DELETE FROM "+table+" WHERE friendship_id=$1",[id]);
      if(table==="pair_notice") expect(rowCount).toBe(1);
      if(table==="consent_owners") expect(rowCount).toBe(2);
    }
    if(gone) expect((await tx.query("DELETE FROM friendships WHERE id=$1",[id])).rowCount).toBe(1);
  };
  for (const gone of [true,false]) {
    it.each([...routes.filter(r=>r.startsWith("v")), "v1 OFF","v2 OFF","v3 OFF","socket"])("review "+(gone?"erase":"end")+" %s",async route=>{
      const {viewer,id,accounts}=await pair();
      const {orderedDelivery}=await import("./consent/v3.js");
      if(route.endsWith("PUT")) await suite.pool.query("DELETE FROM consents WHERE friendship_id=$1 AND account_id=$2",[id,viewer.accountId]);
      await underKey(accounts,async tx=>{
        const started=performance.now();
        const pending=route==="socket" ? transact(suite.pool,db=>orderedDelivery({config:suite.config}).mint(db,viewer.accountId,id))
          .then(()=>[200],e=>[e.status,e.code]) : Promise.resolve(route.endsWith("OFF") ? putOff(route.slice(0,2),viewer,id) : ask(route,viewer,id)).then(wire);
        const exclusive=/^v[12] (OFF|PUT)$/.test(route);
        await waitOn(tx,exclusive?"pg_advisory_xact_lock($1, $2)":keySql);
        await erase(tx,id,gone);
        await tx.query("COMMIT");
        const result=await pending;
        const ms=Math.round(performance.now()-started);
        console.log("PAIR",route,gone,result,ms);
        expect(result).toEqual(route==="socket"?[404,"not_found"]:missing);
        if(route.startsWith("v3")) expect(ms).toBeGreaterThanOrEqual(1950);
      });
    });
  }
  it.each(["v1","v2","v3"])("review OFF absent notice %s",async v=>{
    const {id,viewer}=await pair();
    expect((await suite.pool.query("DELETE FROM pair_notice WHERE friendship_id=$1",[id])).rowCount).toBe(1);
    const enabled=async()=> (await suite.pool.query("SELECT 1 FROM consents WHERE friendship_id=$1 AND account_id=$2",[id,viewer.accountId])).rowCount;
    expect(await enabled()).toBe(1);
    for (let i=0;i<2;i++) {
      const result=await putOff(v,viewer,id);
      expect(result.statusCode).toBe(200);
      expect(await enabled()).toBe(0);
    }
    if(v!=="v3"){
      expect(wire(await ask(v+" PUT",viewer,id))).toEqual([500,'{"error":"internal"}']);
      expect(await enabled()).toBe(0);
    }
  });
  it.each(["cancelled","ended","expired","declined","ringOut","double"])("review retained %s",async state=>{
    const {id,caller,callee}=await ring();
    await underKey([caller.accountId,callee.accountId],async tx=>{
      const pending=Promise.resolve(people.action(callee,id,"accept"));
      await waitOn(tx,keySql);
      let other;
      if(state==="double") {
        other=Promise.resolve(people.action(callee,id,"accept"));
        const pid=(await tx.query("SELECT pg_backend_pid() pid")).rows[0].pid;
        await expect.poll(async()=> (await suite.pool.query("SELECT 1 FROM pg_stat_activity WHERE application_name=current_setting('application_name') AND $1=ANY(pg_blocking_pids(pid)) AND position($2 in query)>0",[pid,keySql])).rowCount).toBe(2);
      } else if(state==="ringOut") await people.ringOut(tx,id);
      else expect((await tx.query("UPDATE calls SET state=$2 WHERE id=$1",[id,state])).rowCount).toBe(1);
      await tx.query("COMMIT");
      const responses=await Promise.all(other?[pending,other]:[pending]);
      const stored=(await suite.pool.query("SELECT state FROM calls WHERE id=$1",[id])).rows[0].state;
      console.log("RETAINED",state,stored,responses.map(r=>r.statusCode));
      if(other) {
        expect(stored).toBe("accepted");
        const statuses=responses.map(r=>r.statusCode).sort();
        expect(statuses[0]).toBe(200);
        expect([200,503]).toContain(statuses[1]);
        for (const response of responses) if(response.statusCode===503) expect(response.body).toBe('{"error":"internal"}');
        const retry=await people.action(callee,id,"accept");
        expect(retry.statusCode).toBe(200);
        expect(retry.json().id).toBe(id);
      } else {
        expect(stored).toBe(state==="ringOut"?"expired":state);
        expect(wire(responses[0])).toEqual([409,stored==="expired"?'{"error":"ring_expired"}':'{"error":"conflict"}']);
      }
    });
  });
  it("review terminal wait with deletion rolled back",async()=>{
    const {id,caller,callee}=await ring();
    const eraser=await suite.pool.connect();
    try{
      await underKey([caller.accountId,callee.accountId],async tx=>{
        await tx.query("UPDATE calls SET state='cancelled' WHERE id=$1",[id]);
        const pending=Promise.resolve(people.action(callee,id,"accept"));
        await waitOn(tx,keySql);
        await eraser.query("BEGIN");
        const deletion=eraser.query("DELETE FROM calls WHERE id=$1",[id]);
        await waitOn(tx,"DELETE FROM calls");
        await tx.query("COMMIT");
        expect((await deletion).rowCount).toBe(1);
        await waitOn(eraser,"state IN ('ended','expired','declined','cancelled') FOR UPDATE");
        await eraser.query("ROLLBACK");
        expect(wire(await pending)).toEqual([409,'{"error":"conflict"}']);
        expect((await suite.pool.query("SELECT state FROM calls WHERE id=$1",[id])).rows).toEqual([{state:"cancelled"}]);
      });
    }finally{await eraser.query("ROLLBACK");eraser.release();}
  });
  it("review migration 021 backfill and trigger",async()=>{
    const fs=await import("node:fs/promises");
    const tx=await suite.pool.connect();
    try {
      await tx.query("BEGIN");
      await tx.query("CREATE SCHEMA review_t052t1r2a");
      await tx.query("SET LOCAL search_path=review_t052t1r2a");
      for (const f of (await fs.readdir("migrations")).sort().filter(f=>f<"021")) await tx.query(await fs.readFile("migrations/"+f,"utf8"));
      await tx.query("INSERT INTO accounts (id,handle,terms_version,declared_adult) SELECT i,i,current_date,true FROM unnest(ARRAY['a','b','c']) i");
      await tx.query("INSERT INTO friendships(id,account_a,account_b,since,removed_at) VALUES ('old','a','b',now(),NULL),('removed','b','c',now(),now())");
      await tx.query(await fs.readFile("migrations/021_pair_notice.sql","utf8"));
      await tx.query("INSERT INTO friendships(id,account_a,account_b,since) VALUES ('new','a','c',now())");
      expect((await tx.query("SELECT friendship_id FROM pair_notice ORDER BY 1")).rows.map(r=>r.friendship_id)).toEqual(["new","old","removed"]);
    } finally {await tx.query("ROLLBACK");tx.release();}
  });
  it.each(["stranger","unknown","removed","blocked","closed","peerSuspended","suspended","sessionEnded"])("review create %s",async state=>{
    const {viewer,peer,id,accounts}=await pair();
    let actor=viewer,target=id;
    if(state==="stranger") actor=await people.person();
    if(state==="unknown") target=newOpaqueId("fshp");
    if(state==="removed") await unfriend(id);
    if(state==="blocked") expect((await people.block(peer,viewer)).statusCode).toBe(204);
    if(state==="closed") expect((await people.send("DELETE","/v1/account",peer)).statusCode).toBe(200);
    if(state==="peerSuspended"||state==="suspended") await suite.pool.query("UPDATE accounts SET status='suspended',status_reason='rules' WHERE id=$1",[(state==="suspended"?viewer:peer).accountId]);
    if(state==="sessionEnded") await suite.pool.query("DELETE FROM sessions WHERE account_id=$1",[viewer.accountId]);
    const actual=await withoutWait(accounts,()=>ask("call create",actor,target));
    console.log("CREATE",state,actual);
    expect(actual).toEqual(state==="suspended"?[403,'{"error":"suspended"}']:state==="sessionEnded"?[401,'{"error":"unauthorized"}']:missing);
  });

