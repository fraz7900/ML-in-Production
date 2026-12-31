import {it, expect} from "vitest";
import {unfriendWorld, logged} from "./test-unfriend.js";

it("DELETE input and stored state after each request", async()=>{
  const w=await unfriendWorld();
  try {
    for (const [type,payload] of [
      ["application/json",'{"nested":{"irrelevant":1}}'],["application/json","[1]"],["application/json","0"],
      ["application/json",'""'],["application/json","{"],["text/plain","remove"],["application/octet-stream","bytes"],
      ["application/json",""],["text/plain",""],["application/json",undefined],["text/plain",undefined],
      [undefined,undefined]
    ]) {
      const c=await w.call("accepted");
      const result=await w.app.inject({method:"DELETE",url:"/v1/friendships/"+c.friendshipId,
        headers:{authorization:"Bearer "+c.caller.sessionToken,...(type && {"content-type":type})},
        ...(payload!==undefined && {payload})});
      const facts=[result.statusCode,result.body,await w.stored(c.friendshipId),await w.callState(c.id)];
      console.log(type,JSON.stringify(payload),facts);
      const refused=[400,'{"error":"invalid_request"}',{removed:false,consents:2},"accepted"];
      const removed=[204,"",{removed:true,consents:0},"ended"];
      const unsupported=type==="application/octet-stream";
      const parser=unsupported || (type==="application/json" && (!payload || payload==="{"));
      const parseError=[unsupported?415:400,'{"error":"bad_request"}',{removed:false,consents:2},"accepted"];
      expect.soft(facts).toEqual(!type ? removed : parser ? parseError : refused);
    }
  } finally { await w.close(); }
},60000);

it("logged tracks committed inserts even when the source is gone and unwinds on failure",async()=>{
 const w=await unfriendWorld();
 try {
   const pool=w.suite.pool;
   await pool.query("CREATE TABLE proof (id text PRIMARY KEY)");
   const log=(act:()=>Promise<void>)=>logged(pool,"INSERT ON proof FOR EACH ROW","NEW.id",act);
   const clean=async()=>expect(await w.sql(`SELECT to_regclass('unfriend_log') AS t,
     to_regprocedure('unfriend_note()') AS f, EXISTS (SELECT FROM pg_trigger WHERE tgrelid='proof'::regclass
     AND tgname='unfriend_note') AS active`)).toEqual([{t:null,f:null,active:false}]);
   const rows=await log(async()=>{
     await pool.query("BEGIN; INSERT INTO proof VALUES ('aborted'); ROLLBACK");
     await pool.query("INSERT INTO proof VALUES ('a'),('b'); INSERT INTO proof VALUES ('a') ON CONFLICT DO NOTHING");
     await pool.query("DELETE FROM proof; INSERT INTO proof VALUES ('a'); DELETE FROM proof");
   });
   expect(rows.sort()).toEqual(['a','a','b']);
   await clean();
   await expect(log(async()=>{throw new Error('failed callback')})).rejects.toThrow("failed callback");
   await clean();
 } finally { await w.close(); }
},60000);

