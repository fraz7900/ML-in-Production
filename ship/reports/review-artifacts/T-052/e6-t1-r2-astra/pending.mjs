import config from "./delta.mjs";
config.plugins.push({name:"pending",enforce:"pre",transform(code,id) {
  if(!id.endsWith("/src/t1-ended-pair.test.ts")) return;
  const marker='media: { ...idleMedia, occupied:';
  if(!code.includes(marker)) throw Error("missing media stub");
  code=code.replace(marker,'media: { ...idleMedia, open: async (...args) => { if (!gate) return idleMedia.open(...args); starts++; signal(); await gate; return "sid"; }, occupied:');
  return {code:code.trim().slice(0,-3)+`
  let starts=0, signal, release, gate;
  it("review forced pending",async()=>{
    const entered=new Promise(resolve=>{signal=resolve});
    gate=new Promise(resolve=>{release=resolve});
    const {id,callee}=await ring();
    const first=Promise.resolve(people.action(callee,id,"accept"));
    try {
      await entered;
      const pending=(await suite.pool.query("SELECT state, room_ready_at IS NULL AS pending FROM calls WHERE id=$1",[id])).rows;
      expect(pending).toEqual([{state:"accepted",pending:true}]);
      const second=await people.action(callee,id,"accept");
      console.log("PENDING",process.env.REVIEW,pending,wire(second));
      expect(wire(second)).toEqual([503,'{"error":"internal"}']);
    } finally {release();}
    const winner=await first;
    const retry=await people.action(callee,id,"accept");
    expect([winner.statusCode,retry.statusCode]).toEqual([200,200]);
    expect([winner.json().id,retry.json().id]).toEqual([id,id]);
    expect(starts).toBe(1);
    console.log("READY",process.env.REVIEW,"winner and retry 200, same id, opens",starts);
  });
});`,map:null};
}});
export default config;
