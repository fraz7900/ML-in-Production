  it.each(["ringing", "accepted"])("Astra: concurrent cleanup insert wins against %s accept", async state => {
    const { b, call } = await ringingCall();
    const holder = await db.pool.connect();
    const opened = vi.spyOn(media, "open");
    try {
      await holder.query("BEGIN");
      const pid = (await holder.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      await holder.query("UPDATE calls SET state=$2, ring_expires_at=now()+interval '60 seconds', accepted_at=CASE WHEN $2='accepted' THEN now() END WHERE id=$1",[call.id,state]);
      await holder.query("INSERT INTO room_cleanup(call_id) VALUES ($1)",[call.id]);
      const req = Promise.resolve(action(b, call.id, "accept"));
      await expect.poll(async () => (await db.pool.query("SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))",[pid])).rowCount).toBeGreaterThan(0);
      await holder.query("COMMIT");
      expect((await req).statusCode).toBe(503);
      expect((await db.pool.query("SELECT state FROM calls WHERE id=$1",[call.id])).rows[0].state).toBe(state);
      expect(await provisioningRows(call.id)).toBe(0);
      expect(opened.mock.calls.length).toBe(0);
      await retryCleanupNow(call.id);
      const pair = await Promise.all([action(b,call.id,"accept"),action(b,call.id,"accept")]);
      expect(pair.map(x=>x.statusCode)).toContain(200);
      expect(opened.mock.calls.length).toBe(1);
      expect(await generation(call.id)).toEqual(await liveGeneration(call.id));
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
      opened.mockRestore();
    }
  });
  it("Astra: end between accept reservation and send",async()=>{
    const {a,b,call}=await ringingCall();
    const holder=await db.pool.connect();
    const send=media.open;
    let liveDuringCleanup=false;
    const opened=vi.spyOn(media,"open").mockImplementation(async(id,nonce)=>{
      const sid=await send(id,nonce);
      liveDuringCleanup=await cleanupRows(id)===1 && await rooms(id)===1;
      return sid;
    });
    let request;
    try {
      await holder.query(SEND_LOCK_TAKE,[call.id]);
      request=Promise.resolve(action(b,call.id,"accept"));
      await expect.poll(()=>provisioningRows(call.id)).toBe(1);
      expect((await action(a,call.id,"end")).statusCode).toBe(503);
      expect(await cleanupRows(call.id)).toBe(1);
      expect(opened.mock.calls.length).toBe(0);
      await holder.query(SEND_LOCK_DROP,[call.id]);
      await request;
      const result = {liveDuringCleanup,opens:opened.mock.calls.length, cleanup:await cleanupRows(call.id),
        live:await rooms(call.id), provisioning:await provisioningRows(call.id),generation:await generation(call.id)};
      console.log("after-end",JSON.stringify(result));
      expect(result.generation).toEqual({room_nonce:null,room_sid:null});
      expect(result.opens).toBe(0);
    } finally {
      await holder.query("SELECT pg_advisory_unlock_all()");
      holder.release();
      await request;
      opened.mockRestore();
      await media.close(call.id,[]);
    }
  });
  it("Astra: falsy rejected CreateRoom must not settle",async()=>{
    const {b,call}=await ringingCall();
    const upstream=globalThis.fetch;
    const fault=vi.spyOn(globalThis,"fetch").mockImplementation((input,init)=>
      String(input).endsWith("/CreateRoom") ? Promise.reject(undefined) : upstream(input,init));
    try {
      const response=await action(b,call.id,"accept");
      const row=(await db.pool.query("SELECT room_ready_at IS NOT NULL AS ready,room_nonce IS NOT NULL AS nonce,room_sid IS NOT NULL AS sid FROM calls WHERE id=$1",[call.id])).rows[0];
      const result={status:response.statusCode,...row,rooms:await rooms(call.id),pending:await provisioningStates(call.id)};
      console.log("rejected",JSON.stringify(result));
      expect(result).toEqual({status:503,ready:false,nonce:false,sid:false,rooms:0,pending:[{state:"ambiguous"}]});
    } finally { fault.mockRestore(); }
  });
  it("Astra: token reserve during cleanup (1e)",async()=>{
    const {a,call}=await acceptedCallWithToken(60);
    await db.pool.query("INSERT INTO room_cleanup(call_id) VALUES ($1)",[call.id]);
    const opened=vi.spyOn(media,"open");
    try {
      const status=(await token(a,call.id)).statusCode;
      const result={status,opens:opened.mock.calls.length,cleanup:await cleanupRows(call.id),rooms:await rooms(call.id)};
      console.log("token-repair",JSON.stringify(result));
      expect(result).toEqual({status:503,opens:0,cleanup:1,rooms:0});
    } finally {opened.mockRestore();}
  });

  it("Astra: direct settle cannot publish an ended generation", async()=>{
    const {b,call}=await ringingCall();
    await db.pool.query("UPDATE calls SET state='ended' WHERE id=$1",[call.id]);
    await db.pool.query("INSERT INTO room_provisioning(call_id,nonce,kind,state) VALUES ($1,'room_t1b_end','accept','sending')",[call.id]);
    const services = { ...db, delivery: new Delivery(undefined), rate: {} as never, media, warnRoomCleanup: () => undefined };
    await change(db.pool,async(client,deliver)=>{
      const {call:current}=await lockCall(client,call.id);
      await settleRoomProvisioning(client,deliver,services,current,{nonce:"room_t1b_end",kind:"accept",state:"sending"},true,"RM_end");
    });
    expect(await generation(call.id)).toEqual({room_nonce:null,room_sid:null});
    expect((await db.pool.query("SELECT room_ready_at FROM calls WHERE id=$1",[call.id])).rows[0].room_ready_at).toBeNull();
  });
  it("Astra: token route treats null SID as stale (1e)",async()=>{
    const {a,b,call}=await ringingCall();
    expect((await action(b,call.id,"accept")).statusCode).toBe(200);
    await db.pool.query("UPDATE calls SET room_sid=NULL WHERE id=$1",[call.id]);
    const status=(await token(a,call.id)).statusCode;
    const row=await generation(call.id);
    console.log("stale",JSON.stringify({status,nullSID:row.room_sid===null}));
    expect(status===503 || row.room_sid!==null).toBe(true);
  });
