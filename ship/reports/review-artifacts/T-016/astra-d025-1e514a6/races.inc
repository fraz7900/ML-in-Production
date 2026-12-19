  for (const scenario of ["session expiry", "drain before lock"]) {
    it("delta race " + scenario, async () => {
      const {a,b,call}=await acceptedCallWithToken(60);
      const proxy = scenario==="drain before lock" ? await intermediary("unavailable") : undefined;
      const original=media.open, paused=latch(), resume=latch();
      let sender:any;
      media.open=async(id,nonce)=>{
        paused.resolve();
        await resume.promise;
        return original(id,nonce);
      };
      const request=Promise.resolve(token(a,call.id));
      try {
        await paused.promise;
        expect((await block(a,b)).statusCode).toBe(503);
        await retryCleanupNow(call.id);
        const row=(await db.pool.query("SELECT nonce FROM room_reconciliation WHERE call_id=$1 AND provisioning_state='sending' AND alerted",[call.id])).rows[0];
        expect(row).toBeDefined();
        const holders=async()=> (await db.pool.query(`SELECT pid FROM pg_locks
          WHERE locktype='advisory' AND granted AND database=(SELECT oid FROM pg_database WHERE datname=current_database())
          AND (classid::bigint<<32 | objid::bigint)=hashtextextended('room_send:' || $1::text,0)`,[call.id])).rows;
        expect(await holders()).toHaveLength(1);
        if (!proxy) {
          const pid=(await holders())[0].pid;
          sender=(db.pool as any)._clients.find((c:any)=>c.processID===pid);
          // Only this test sender. Delay receipt of the disconnect like a network interruption.
          await sender.query("SET idle_session_timeout='250ms'");
          sender.connection.stream.pause();
          await expect.poll(holders,{timeout:3000}).toHaveLength(0);
        }
        expect(await media.probe(call.id)).toBeNull();
        if (proxy) {
          // Operator checks the intermediary, which is drained. Before the SQL runs
          // the sender reaches the hop and gets a 503. The hop now holds one request.
          expect(proxy.held).toHaveLength(0);
          resume.resolve();
          await request;
          expect(proxy.held).toHaveLength(1);
        }
        console.log(scenario,"before SQL",await provisioningStates(call.id));
        await db.pool.query(OPERATOR_RELEASE,[call.id,row.nonce]);
        await retryCleanupNow(call.id);
        console.log(scenario,"after cleanup",await cleanupRows(call.id),await provisioningStates(call.id));
        if (proxy) await forwardHeld(proxy);
        else {
          resume.resolve();
          await expect.poll(async()=> (await liveKit.listRooms([call.id])).length).toBe(1);
          // Deliver the delayed disconnect only after the real room exists.
          sender.on("error",()=>{});
          sender.connection.stream.resume();
          await request;
        }
        await retryCleanupNow(call.id);
        expect([await cleanupRows(call.id),await provisioningStates(call.id),(await liveKit.listRooms([call.id])).length]).toEqual([0,[],0]);
      } finally {
        if(sender){sender.on("error",()=>{}); sender.connection.stream.resume();}
        resume.resolve(); await request; media.open=original; proxy?.restore(); await media.close(call.id,[]);
      }
    },12000);
  }
