  it("Astra single forward between absence snapshot and deletion",async()=>{
    const {a,b,call}=await acceptedCallWithToken(60);
    const p=await intermediary("unavailable");
    const probe=media.probe;
    try {
      expect((await token(a,call.id)).statusCode).toBe(503);
      media.probe=async(id)=>{
        const snapshot=await probe(id);expect(snapshot).toBeNull();
        await forwardHeld(p);
        expect(await probe(id)).not.toBeNull();return snapshot;
      };
      const status=(await block(a,b)).statusCode;
      media.probe=probe;
      const afterBlock=(await liveKit.listRooms([call.id])).length;
      for(let i=0;i<3;i++)await retryCleanupNow(call.id);
      const rows=[await cleanupRows(call.id),(await db.pool.query("SELECT nonce FROM room_provisioning WHERE call_id=$1",[call.id])).rowCount];
      console.log({status,afterBlock,rows});
      expect(await probe(call.id)).toBeNull();expect(rows).toEqual([0,0]);
    }finally{media.probe=probe;p.restore();await media.close(call.id,[])}
  });
