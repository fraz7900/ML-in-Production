export default {plugins:[{name:'review-helpers',enforce:'pre',transform(code,id){
 if(!id.endsWith('/src/join-schedule.test.ts')) return;
 return code + `
it("R2 independent steps and release", async () => {
 const acquire = new Deferred(), blocked = new Deferred();
 const a = new Transaction(undefined,acquire), b = new Transaction(), c = new Transaction(), d = new Transaction(undefined,blocked);
 const db = database([a,b,c,d]);
 const one = db.pool.connect(), two = await db.pool.connect(), three = await db.pool.connect();
 let got = false;
 one.then(()=>{got=true});
 await flush(); expect(got).toBe(false);
 acquire.reply("ok"); const first = await one;
 const last = expect(db.pool.connect()).rejects.toThrow("fail"); blocked.reply("fail"); await last;
 const writes = [];
 [a,b,c].forEach((s,i)=>s.writes.push(()=>writes.push(i)));
 const result = Promise.allSettled([first,two,three].map(client=>client.query("COMMIT")));
 await Promise.all([a,b,c].map(s=>s.commitSent.promise));
 c.reply("unknown"); a.reply("ok"); b.reply("fail");
 expect(writes).toEqual([2,0]);
 expect((await result).map(r=>r.status==="rejected"?r.reason.message:r.status)).toEqual(["fulfilled","fail","unknown"]);
 const err=new Error("expired"); first.release(); two.release(err); three.release(true);
 expect(db.destroyed).toEqual([{client:1,error:err},{client:2,error:true}]);
});
it("R2 silent expiry and simultaneous timers",async()=>{
 const clock = new ScheduleClock(), s = new Transaction(), db=database([s]);
 const client=await db.pool.connect();
 const seen=[];
 client.query("COMMIT").catch(e=>{seen.push([e.message,clock.now()]);client.release(e)});
 await s.commitSent.promise; s.reply("silent");
 clock.schedule(10,()=>seen.push("first")); clock.schedule(10,()=>s.expire());
 clock.advance(10); await flush(); expect(seen).toEqual([]); clock.expectDeadlines(10,10);
 clock.fire(10,1); await flush(); expect(seen).toEqual([["unknown",10]]);
 expect(db.destroyed).toEqual([{client:0,error:new Error("unknown")}]);
 clock.expectDeadlines(10); clock.fire(10); clock.expectDeadlines(); expect(seen[1]).toBe("first");
});
`
}}]}
