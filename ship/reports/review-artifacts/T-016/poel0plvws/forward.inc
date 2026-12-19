  it.each(["redirect","unavailable"] as const)("R2 schema-independent %s",async mode=>{
    const {a,b,call,jwt,expiresAt}=await acceptedCallWithToken(mode==="redirect"?60:2);
    const proxy=await intermediary(mode);
    try {
      expect((await token(a,call.id)).statusCode).toBe(503);
      const blockStatus=(await block(a,b)).statusCode;
      const repeated=(await block(a,b)).statusCode;
      if(mode==="unavailable") await waitPast(new Date(Date.parse(expiresAt)+5300));
      await retryCleanupNow(call.id);
      const counts=async()=>[await cleanupRows(call.id),(await db.pool.query("SELECT 1 FROM room_provisioning WHERE call_id=$1",[call.id])).rowCount];
      const before=await counts();
      await forwardHeld(proxy);
      expect(await liveKit.listRooms([call.id])).toHaveLength(1);
      await retryCleanupNow(call.id);
      const roomCount=(await liveKit.listRooms([call.id])).length;
      const replay=await join(jwt);
      replay?.destroy();
      const result={blockStatus,repeated,before,after:await counts(),roomCount,joined:!!replay};
      console.log(mode,JSON.stringify(result));
      expect(result).toEqual({blockStatus:503,repeated:204,before:[1,1],after:[0,0],roomCount:0,joined:false});
    }finally{proxy.restore();await media.close(call.id,[]);}
  },18000);
