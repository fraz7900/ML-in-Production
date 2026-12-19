  const pause = (ms:number) => new Promise(resolve => setTimeout(resolve,ms));
  async function counts(id:string) {
    return [await cleanupRows(id),(await db.pool.query("select nonce from room_provisioning where call_id=$1",[id])).rowCount];
  }
  it.each(["unavailable","redirect"] as const)("Astra one forward %s", async mode=>{
    const {a,b,call,jwt,expiresAt}=await acceptedCallWithToken(mode==="redirect"?60:2);
    const proxy=await intermediary(mode);
    try {
      const repair=(await token(a,call.id)).statusCode;
      const first=(await block(a,b)).statusCode, second=(await block(a,b)).statusCode;
      const retryRows=await counts(call.id);
      if(mode==="unavailable") await waitPast(new Date(Date.parse(expiresAt)+10000));
      await retryCleanupNow(call.id);
      const before=await counts(call.id);
      await forwardHeld(proxy);
      expect(await liveKit.listRooms([call.id])).toHaveLength(1);
      await retryCleanupNow(call.id);
      const after=await counts(call.id);
      const rooms=(await liveKit.listRooms([call.id])).length;
      const replay=await join(jwt); replay?.destroy();
      console.log(mode,{repair,first,second,retryRows,before,after,rooms,admitted:!!replay,msPastExp:Date.now()-Date.parse(expiresAt)});
      expect([repair,first,second,retryRows,before,after,rooms,!!replay]).toEqual([503,503,204,[1,1],[1,1],[0,0],0,false]);
    } finally {proxy.restore(); await media.close(call.id,[])}
  },25000);
  it("Astra ten sockets with independent lock observer",async()=>{
    const [a,b,c,d]=await Promise.all(Array.from({length:4},()=>deliveryUser()));
    const f=await friends(a,b), g=await friends(c,d);
    const watchers=await Promise.all(Array.from({length:10},()=>watch(b)));
    const {Pool}=await import("pg");
    const control=new Pool({connectionString:db.config.DATABASE_URL,max:1});
    try {
      await control.query("begin");
      await control.query("select * from sessions where account_id=$1 for update",[b.accountId]);
      expect((await chat(a,f)).statusCode).toBe(201);
      await pause(200);
      const waiting=(await control.query("select count(*)::int as n from pg_stat_activity where pg_backend_pid()=any(pg_blocking_pids(pid))")).rows[0].n;
      const start=Date.now(), status=(await chat(c,g)).statusCode, ms=Date.now()-start;
      console.log({waiting,status,ms});
      expect(waiting).toBeGreaterThan(0); expect(status).toBe(201); expect(ms).toBeLessThan(1500);
    } finally {await control.query("rollback"); await control.end(); watchers.forEach(w=>w.socket.close())}
  },12000);
  it("Astra mixed budget and recovery in the same Delivery",async()=>{
    const held=latch(); let active=0,peak=0,total=0,warnings=0;
    const run=async()=>{total++; peak=Math.max(peak,++active); await held.promise; active--};
    const delivery=new Delivery({standard:run,voip:run},()=>warnings++);
    const ring=async()=>({kind:"call.ringing",callId:newOpaqueId("call"),friendshipId:newOpaqueId("fshp"),callerHandle:"caller_one",ringExpiresAt:new Date(Date.now()+60000).toISOString()});
    for(let i=0;i<4;i++) delivery.standard("s"+i,{kind:"friend.request.received"});
    await pause(1800);
    for(let i=0;i<4;i++) delivery.voip("v"+i,ring);
    await pause(150); const during=active;
    held.resolve(); await pause(100); delivery.voip("s0",ring); await pause(100);
    console.log({during,peak,total,warnings}); expect([during,peak,total,warnings]).toEqual([4,4,5,8]);
  });
  it("Astra abort acknowledged immediately and settled after 90 ms",async()=>{
    let calls=0,warnings=0,aborted=false,settled=false;
    const delivery=new Delivery({standard:(_a,_p,signal)=>{
      if(++calls===1) return new Promise<void>(resolve=>signal.addEventListener("abort",()=>{
        aborted=true;setTimeout(()=>{settled=true;resolve()},90);
      }));
    },voip(){}},()=>warnings++);
    for(let i=0;i<2;i++) delivery.standard("same",{kind:"friend.request.received"});
    await pause(1900); console.log({calls,warnings,aborted,settled}); expect([calls,warnings]).toEqual([2,1]);
  });
  it("Astra accepted ambiguous repair alerts after thresholds",async()=>{
    const {a,b,call}=await acceptedCallWithToken(60); const proxy=await intermediary("unavailable");
    const logs:string[]=[];
    const worker=buildApp({...db,config:{...db.config,ROOM_CLEANUP_ALERT_ATTEMPTS:1,ROOM_CLEANUP_ALERT_AGE_SECONDS:1},media,maintenance:true,log:line=>logs.push(line)});
    try {
      expect((await token(a,call.id)).statusCode).toBe(503);
      let probes=0; const direct=media.probe;
      media.probe=async id=>{if(id===call.id) probes++; return direct(id)};
      try {await worker.ready();await pause(6200)} finally {await worker.close();media.probe=direct}
      const rows=(await db.pool.query("select call_state,provisioning_state,alerted from room_reconciliation where call_id=$1",[call.id])).rows;
      const alerts=logs.filter(line=>line.includes("room_cleanup_stuck")).length;
      console.log({rows,probes,alerts}); expect(probes).toBeGreaterThan(0);expect(alerts).toBe(1);
    } finally {proxy.restore();await forwardHeld(proxy);await block(a,b)}
  },15000);
  it("Astra README release with paused sender and no intermediary",async()=>{
    const {a,b,call,jwt}=await acceptedCallWithToken(60);
    const entered=latch(),resume=latch(),direct=media.open;
    media.open=async(id,n)=>{entered.resolve();await resume.promise;await direct(id,n)};
    const pending=Promise.resolve(token(a,call.id));
    try {
      await entered.promise; await pause(2200);
      expect((await block(a,b)).statusCode).toBe(503);
      const row=(await db.pool.query("select nonce,state,clock_timestamp()-updated_at>interval '2 seconds' as aged from room_provisioning where call_id=$1",[call.id])).rows[0];
      expect(row.aged).toBe(true); expect(await liveKit.listRooms([call.id])).toHaveLength(0);
      await db.pool.query(OPERATOR_RELEASE,[call.id,row.nonce]);await retryCleanupNow(call.id);
      const released=await counts(call.id); resume.resolve();await pending;await retryCleanupNow(call.id);
      const rooms=(await liveKit.listRooms([call.id])).length, replay=await join(jwt);
      replay?.destroy();console.log({state:row.state,aged:row.aged,released,rooms,admitted:!!replay});
      expect([rooms,!!replay]).toEqual([0,false]);
    } finally {resume.resolve();await pending; media.open=direct;await media.close(call.id,[])}
  },12000);
  it("Astra cleanup only alert is in the operator list",async()=>{
    const {a,b,call}=await acceptedCallWithToken(60);failRoomClose.add(call.id);
    try {
      await block(a,b);await retryCleanupNow(call.id);
      const all=(await db.pool.query("select status,alerted from room_reconciliation where call_id=$1",[call.id])).rows;
      const listed=(await db.pool.query("SELECT * FROM room_reconciliation WHERE provisioning_state IN ('sending', 'ambiguous') ORDER BY started_at")).rows.filter(r=>r.call_id===call.id).length;
      console.log({all,listed});expect(all[0].alerted).toBe(true);expect(listed).toBe(1);
    } finally {failRoomClose.delete(call.id);await retryCleanupNow(call.id)}
  });
