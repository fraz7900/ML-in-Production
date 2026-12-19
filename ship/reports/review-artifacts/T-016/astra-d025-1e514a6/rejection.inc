  it("delta falsey rejection remains ambiguous",async()=>{
    const {a,call}=await acceptedCallWithToken(60);
    const original=media.open;
    media.open=async()=>Promise.reject(undefined);
    try {
      expect((await token(a,call.id)).statusCode).toBe(503);
      expect(await provisioningStates(call.id)).toEqual([{state:"ambiguous"}]);
    } finally { media.open=original; await media.close(call.id,[]); }
  },9000);
