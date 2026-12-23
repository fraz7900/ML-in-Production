  it("F-T-041-341 refuses a message used as request id",async()=>{
    const r=request(...await pair(),{id:"call me at the cafe"});
    const c=await pool.connect();
    try {
      await c.query("BEGIN");
      const result=await outcome(insert(c,"talk_requests",r));
      if(result==="ok"){
        await c.query("UPDATE talk_requests SET status='accepted',closed_at=created_at WHERE id=$1",[r.id]);
        await insert(c,"calls",practiceCall(r,{accept_session_digest:DIGEST}));
        console.log("stored", (await c.query("SELECT talk_request_id FROM calls WHERE talk_request_id=$1",[r.id])).rows);
      }
      expect(result).toBe("23514");
    }finally{await c.query("ROLLBACK");c.release()}
  });
  it("guard boundaries and no-op",async()=>{
    const r=await add("talk_requests",request(...await pair()));
    expect((await pool.query("UPDATE talk_requests SET id=id WHERE id=$1",[r.id])).rowCount).toBe(1);
    for(const expr of ["id=NULL","id=id||'x'","language=NULL","expires_at=expires_at+interval '1 microsecond'","created_at=created_at-interval '1 microsecond'"])
      await refused(pool.query("UPDATE talk_requests SET "+expr+" WHERE id=$1",[r.id]),"talk_requests_guard");
    await expect(pool.query("UPDATE talk_requests SET status=NULL WHERE id=$1",[r.id])).rejects.toMatchObject({code:"23502"});
    await close(r,"accepted","expires_at - interval '1 microsecond'");
    await refused(pool.query("UPDATE talk_requests SET id=id WHERE id=$1",[r.id]),"talk_requests_guard");
  });
  it("test request history and session assumptions",async()=>{
    const [a,b]=await pair();
    const r=await add("talk_requests",request(a,b));
    const c=await pool.connect();
    try {
      await c.query("BEGIN");
      await c.query("DELETE FROM talk_requests WHERE id=$1",[r.id]);
      await insert(c,"talk_requests",{...r,language:"de"});
      await c.query("UPDATE talk_requests SET status='accepted',closed_at=created_at WHERE id=$1",[r.id]);
      await insert(c,"calls",practiceCall(r));
      console.log("replacement",(await c.query("SELECT language,accept_session_digest FROM talk_requests t JOIN calls c ON t.id=c.talk_request_id WHERE t.id=$1",[r.id])).rows);
      await expect(c.query("DELETE FROM talk_requests WHERE id=$1",[r.id])).rejects.toMatchObject({code:"23503"});
    }finally{await c.query("ROLLBACK");c.release()}
  });
  it("two accepts, opposite requests and expiry",async()=>{
    const [one,two]=await Promise.all([pool.connect(),pool.connect()]);
    try{
      const {rows:[p]}=await two.query("SELECT pg_backend_pid() pid");
      const park=async()=>await expect.poll(async()=>(await pool.query("SELECT cardinality(pg_blocking_pids($1))>0 waiting",[p.pid])).rows[0].waiting,{interval:10,timeout:3000}).toBe(true);
      const [a,b]=await pair(),r=request(a,b);
      await one.query("BEGIN");
      await insert(one,"talk_requests",r);
      const opposite=insert(two,"talk_requests",request(b,a)).catch(e=>e.constraint);
      await park(); await one.query("COMMIT");
      expect(await opposite).toBe("pending_talk_request_pair");
      const update="UPDATE talk_requests SET status='accepted',closed_at=expires_at-interval '1 microsecond' WHERE id=$1 AND status='pending'";
      await one.query("BEGIN");
      await one.query(update,[r.id]);
      const second=two.query(update,[r.id]);
      await park();
      await insert(one,"calls",practiceCall(r,{accept_session_digest:DIGEST}));
      await one.query("COMMIT");
      expect((await second).rowCount).toBe(0);
      expect((await pool.query("SELECT accept_session_digest FROM calls WHERE talk_request_id=$1",[r.id])).rows).toEqual([{accept_session_digest:DIGEST}]);
      const equal=update.replace("-interval '1 microsecond'","");
      const expire=equal.replace("'accepted'","'expired'");
      const s=await add("talk_requests",request(...await pair()));
      await one.query("BEGIN");
      await one.query(expire,[s.id]);
      const accept=two.query(equal,[s.id]);
      await park(); await one.query("COMMIT"); expect((await accept).rowCount).toBe(0);
      const t=await add("talk_requests",request(...await pair()));
      await one.query("BEGIN");
      await one.query("SELECT 1 FROM talk_requests WHERE id=$1 FOR UPDATE",[t.id]);
      const expiring=two.query(expire,[t.id]);
      await park(); await refused(one.query(equal,[t.id]),"talk_requests_guard"); await one.query("ROLLBACK");
      expect((await expiring).rowCount).toBe(1);
    } finally{await one.query("ROLLBACK");one.release();two.release()}
  },20000);
  it("026 failure after new tables rolls back then restarts",async()=>{
    const s=await before026();
    try{
      await expect(migrate(s.pool,new URL("./forced_error/",import.meta.url))).rejects.toMatchObject({code:"22012"});
      expect((await s.pool.query("SELECT to_regclass('talk_requests') r, to_regclass('call_attendance') a, (SELECT count(*)::int FROM schema_migrations WHERE filename=$1) n",[MIGRATION])).rows).toEqual([{r:null,a:null,n:0}]);
      await migrate(s.pool);
      expect((await s.pool.query("SELECT count(*)::int n FROM call_kind_switches")).rows).toEqual([{n:2}]);
    }finally{await s.close()}
  });
  it("legacy row near index size limit",async()=>{
    const s=await before026();
    try{
      const longId=Array.from({length:84},()=>randomUUID().replaceAll("-","")).join("");
      const seeded=await outcome(insert(s.pool,"calls",friendCall(s.ab,s.a,s.b,{id:longId})));
      console.log("legacy noncontract id seed",seeded,"upgrade",await outcome(migrate(s.pool)));
    }finally{await s.close()}
  });
  it("UUID casing and request projection",async()=>{
    const [a,b]=await pair();
    const key="bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
    const r=await add("talk_requests",request(a,b,{idempotency_key:key}));
    await close(r,"accepted");
    console.log("same UUID uppercase",await outcome(insert(pool,"talk_requests",request(a,b,{idempotency_key:key.toUpperCase()}))));
    console.log("unbound acceptance",(await pool.query("SELECT t.status,c.id FROM talk_requests t LEFT JOIN calls c ON c.talk_request_id=t.id WHERE t.id=$1",[r.id])).rows);
  });
