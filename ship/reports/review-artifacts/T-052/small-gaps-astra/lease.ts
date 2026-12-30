import {verdicts} from "./test-s7-model.js";
it("Astra returns the borrowed pool client when the overlap alarm rejects",async()=>{
 const columns=[...verdicts].flatMap(([t,v])=>[...v.columns.keys()].map(c=>({t,c,time:false})));
 const catalog={query:async(sql)=>({rows:sql.includes("information_schema")?columns:[]})};
 const watcher=await database(catalog);
 let leased=false,leases=0,releases=0;
 const client={connection:new EventEmitter(),getTransactionStatus:()=>"I",query:async()=>({rows:[]}),
   release(){expect(leased).toBe(true);leased=false;releases++}};
 const pool={connect:async()=>{expect(leased).toBe(false);leased=true;leases++;return client}};
 const gate=Promise.withResolvers(),entered=Promise.withResolvers();
 const job=watcher.watched(pool,async msg=>{
   if(msg){expect(msg).toContain("a second query");throw Error("alarm failed")}
   entered.resolve();await gate.promise;
 });
 const first=job.query("SELECT 1");
 await entered.promise;
 try{
   expect(leased).toBe(false);
   await expect(job.query("SELECT 2")).rejects.toThrow("alarm failed");
 }finally{gate.resolve();await first}
 expect({leases,releases,leased}).toEqual({leases:2,releases:2,leased:false});
});
