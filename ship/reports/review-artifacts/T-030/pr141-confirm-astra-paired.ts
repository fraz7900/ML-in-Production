// Run as PROBE with MODE=probe and pr141-r3-astra-loop.config.mjs, filter "confirmation paired".
it("confirmation paired streamed confirm", async () => {
  const {Readable} = await import("node:stream");
  const on = await friends(), off = await friends();
  expect(reply(await put(on,on.b,randomUUID())).offer.mine).toBe(true);
  const pair = await Promise.all([on,off].map(async f => {
    const {offer} = reply(await get(f,f.a));
    expect(offer.mine).toBe(false);
    return {f,receipt:offer.receipt};
  }));
  for (const delay of [2500,2700]) {
    const connect = vi.spyOn(suite.pool,"connect");
    try {
      const times = await Promise.all(pair.map(async ({f,receipt}) => {
        const start = performance.now();
        let last = 0;
        const r = await app.inject({method:"POST",url:path(f.id)+"/confirm",headers:{
          authorization:"Bearer "+f.a.sessionToken,"content-type":"application/json"},
          payload:Readable.from((async function*(){
            yield Buffer.from("{");
            await sleep(delay);
            last = performance.now()-start;
            yield Buffer.from(JSON.stringify({receipt}).slice(1));
          })())});
        const elapsed = performance.now()-start;
        expect(r.statusCode).toBe(503);
        expect(elapsed-last).toBeLessThan(50);
        return [Math.round(last),Math.round(elapsed)];
      }));
      console.log("ON/OFF [last chunk,503] ms",times,"pool checkouts",connect.mock.calls.length);
      expect(Math.abs(times[0][1]-times[1][1])).toBeLessThan(50);
      expect(connect).not.toHaveBeenCalled();
    } finally {connect.mockRestore();}
  }
});
