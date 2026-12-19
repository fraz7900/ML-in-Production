  it("R2 accepted ambiguity signals the operator", async () => {
    const {a,call}=await acceptedCallWithToken(60);
    const fault=holdCreateRoom();
    const logs:string[]=[];
    const restarted=buildApp({...db,config:{...db.config,ROOM_CLEANUP_ALERT_AGE_SECONDS:1,ROOM_CLEANUP_ALERT_ATTEMPTS:1},media,maintenance:true,log:s=>logs.push(s)});
    try {
      expect((await token(a,call.id)).statusCode).toBe(503);
      await db.pool.query("UPDATE room_provisioning SET started_at=now()-interval '1 day', updated_at=now()-interval '1 day' WHERE call_id=$1",[call.id]);
      await db.pool.query("UPDATE calls SET room_retry_at=now() WHERE id=$1",[call.id]);
      const probe=vi.spyOn(media,"probe");
      await restarted.ready();
      await expect.poll(()=>probe.mock.calls.filter(([id])=>id===call.id).length,{timeout:8000}).toBeGreaterThanOrEqual(2);
      probe.mockRestore();
      expect((await db.pool.query("SELECT call_state,provisioning_state FROM room_reconciliation WHERE call_id=$1",[call.id])).rows)
        .toEqual([{call_state:"accepted",provisioning_state:"ambiguous"}]);
      expect(logs.filter(line=>line.includes("room_cleanup_stuck"))).toHaveLength(1);
    } finally { fault.restore(); await restarted.close(); }
  },12000);

  it("R2 reservation age alone cannot establish that the sender has drained",async()=>{
    const {a,b,call}=await acceptedCallWithToken(60);
    const original=media.open, paused=latch(), resume=latch();
    media.open=async(id,nonce)=>{ paused.resolve(); await resume.promise; return original(id,nonce); };
    const request=Promise.resolve(token(a,call.id));
    try {
      await paused.promise;
      expect((await block(a,b)).statusCode).toBe(503);
      await new Promise(r=>setTimeout(r,2200));
      await retryCleanupNow(call.id);
      const rows=await db.pool.query("SELECT nonce FROM room_reconciliation WHERE call_id=$1 AND provisioning_state='sending' AND updated_at < now()-interval '2 seconds' AND alerted",[call.id]);
      expect(rows.rowCount).toBe(1);
      expect(await media.probe(call.id)).toBeNull();
      for(let i=0;i<2;i++) await db.pool.query(OPERATOR_RELEASE,[call.id,rows.rows[0].nonce]);
      await retryCleanupNow(call.id);
      expect(await cleanupRows(call.id)).toBe(0);
      resume.resolve();
      await request;
      await retryCleanupNow(call.id);
      expect([await cleanupRows(call.id),await provisioningStates(call.id),(await liveKit.listRooms([call.id])).length]).toEqual([0,[],0]);
    } finally { resume.resolve(); await request; media.open=original; await media.close(call.id,[]); }
  },12000);

  it("R2 accepted release retries once after restart",async()=>{
    const {a,call}=await acceptedCallWithToken(60);
    const fault=holdCreateRoom();
    try{expect((await token(a,call.id)).statusCode).toBe(503)}finally{fault.restore()}
    const nonce=(await db.pool.query("SELECT nonce FROM room_provisioning WHERE call_id=$1",[call.id])).rows[0].nonce;
    for(let i=0;i<2;i++)await db.pool.query(OPERATOR_RELEASE,[call.id,nonce]);
    const restarted=buildApp({...db,media,maintenance:true});
    const opened=vi.spyOn(media,"open");
    try{
      await restarted.ready();
      await expect.poll(()=>provisioningStates(call.id),{timeout:4500}).toEqual([]);
      expect((await token(a,call.id)).statusCode).toBe(200);
      expect(opened.mock.calls.filter(([id])=>id===call.id)).toHaveLength(1);
    }finally{opened.mockRestore();await restarted.close();await media.close(call.id,[])}
  },9000);
