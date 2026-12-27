import {it,expect,vi} from "vitest";
import {Pool} from "pg";
import {pathToFileURL} from "node:url";
import {join} from "node:path";
import {buildApp,createAppPool} from "./app.js";
import {isolatedDatabase,testDatabaseUrl} from "./test-db.js";
import {migrate,migrationFiles,one} from "./db.js";
import {idleMedia} from "./pair-lock-harness.js";
import {callPeople} from "./test-call-ends.js";
import {decisionsOn} from "./staff/decisions.js";
import {readReport} from "./staff/report.js";
import {createEraseLoop} from "./safety/erase/loop.js";
import {runSmallCleanOnce} from "./auth/small-clean.js";
import {mustEndPasses} from "./calls/must-end.js";
import {Delivery} from "./delivery.js";
import {createLogging, NOTICE_CODES} from "./logging.js";
import * as small from "./auth/small-clean.js";
import * as erase from "./safety/erase/loop.js";
import {Redis} from "ioredis";

it("empty and main through 028 to 042 twice",async()=>{
 const url=await testDatabaseUrl(),owner=new Pool({connectionString:url.href});
 try{
 const files=await migrationFiles(new URL("../migrations/",import.meta.url));
 expect(files).toHaveLength(41);
 for(const upgrade of [false,true]){
  const schema="j5s_"+Date.now()+"_"+Number(upgrade);
  await owner.query("CREATE SCHEMA "+schema);
  url.searchParams.set("options","-c search_path="+schema);
  const pool=new Pool({connectionString:url.href});
  try{
   const list=async()=> (await pool.query("SELECT filename FROM schema_migrations ORDER BY filename")).rows.map(r=>r.filename);
   if(upgrade){
    await migrate(pool,pathToFileURL(join(process.env.TMPDIR!,"5327c9ca/projects/yaarian/services/backend/migrations")+"/"));
    expect(await list()).toEqual(files.slice(0,27));
    await pool.query("INSERT INTO accounts (id,handle,install_id,terms_version,declared_adult,status) VALUES ('abc','abc',gen_random_uuid(),now(),true,'banned')");
   }
   await migrate(pool); await migrate(pool);
   expect(await list()).toEqual(files);
   if(upgrade)expect(await one(pool,"SELECT install_id IS NULL AND install_hash IS NOT NULL AND barred_at IS NOT NULL AS ok FROM accounts")).toEqual({ok:true});
   expect(await one(pool,"SELECT enabled FROM call_kind_switches WHERE kind='practice'")).toEqual({enabled:false});
  }finally{await pool.end()}
 }
 }finally{await owner.end()}
});

it("staff and report across erase, one maintenance slot, deleted and replaced accounts",async()=>{
 const suite=await isolatedDatabase(), pool=suite.pool,logs:string[]=[];
 const app=buildApp({config:{...suite.config,FRIEND_CALLS_ENABLED:false},pool,redisPrefix:suite.redisPrefix,media:idleMedia,log:l=>logs.push(l)});
 const outside=createAppPool(suite.config.DATABASE_URL,2), jobs=createAppPool(suite.config.DATABASE_URL,1);
 const people=callPeople(app,pool),act=decisionsOn(outside,"s1");
 const warns:string[]=[],warn=(w:string)=>warns.push(w);
 const holder=await pool.connect();
 try{
 const a=await people.person(),b=await people.person(),id=a.accountId;
 const req=await people.askFriend(a,b);
 const accept=await people.send("POST","/v1/friend-requests/"+req.id+"/actions",b,{requestId:req.id,action:"accept"});
 expect(accept.statusCode).toBe(200);
 const fid=accept.json().friendship.id;
 expect((await people.send("POST","/v1/friendships/"+fid+"/messages",a,{friendshipId:fid,text:"kept test message",extra:1})).statusCode).toBe(400);
 expect((await people.send("POST","/v1/friendships/"+fid+"/messages",a,{friendshipId:fid,text:"kept test message"})).statusCode).toBe(201);
 const mid=(await one(pool,"SELECT id FROM messages")).id;
 const report=()=>people.send("POST","/v1/reports",b,{targetAccountId:id,context:"chat",category:"harassment",messageId:mid});
 expect((await report()).statusCode).toBe(204);
 const rid=(await one(pool,"SELECT id FROM reports")).id;
 expect((await act.preserve(rid)).answer).toBe("done");
 await pool.query("UPDATE accounts SET bio='sample bio' WHERE id=$1",[id]);
 expect((await act.suspend(id,"rules")).answer).toBe("done");
 expect((await people.send("DELETE","/v1/account",a)).statusCode).toBe(200);
 await pool.query("UPDATE account_erasures SET asked_at=now()-interval '51 hours',sign_in_kept_until=now()-interval '27 hours'");
 await pool.query("UPDATE erase_line SET line=now()-interval '49 hours'");
 const invite=await act.invite("nobody");
 expect(invite.answer).toBe("done");
 await pool.query("UPDATE invitations SET expires_at=now()-interval '25 hours'");
 const off=createEraseLoop({mode:"off",pool:jobs,warn});
 await Promise.all([off.tick(),runSmallCleanOnce(jobs,warn)]);
 await off.close();
 expect(await one(pool,"SELECT line>now()-interval '49 hours' AS advanced FROM erase_line")).toEqual({advanced:true});
 expect(await one(pool,"SELECT sign_in_hash IS NULL AS clean FROM account_erasures")).toEqual({clean:true});
 expect((await pool.query("SELECT * FROM invitations")).rowCount).toBe(0);
 expect((await pool.query("SELECT * FROM messages")).rowCount).toBe(1);
 expect((await report()).statusCode).toBe(404);
 await holder.query("BEGIN");
 await holder.query("SELECT 1 FROM account_erasures FOR UPDATE");
 await holder.query("SELECT 1 FROM messages FOR UPDATE");
 await holder.query("SELECT 1 FROM friendships FOR UPDATE");
 const step=createEraseLoop({mode:"chats",pool:jobs,warn});
 const ticking=step.tick();
 expect((await act.ban(id,"rules")).answer).toBe("done");
 expect((await act.emptyBio(id,"sample bio",id)).answer).toBe("changed");
 expect((await act.closeAccount(id)).answer).toBe("barred");
 expect((await act.lift(id)).answer).toBe("done");
 expect((await act.suspend(id,"rules")).answer).toBe("no_living_account");
 expect((await act.closeAccount(b.accountId)).answer).toBe("done");
 const read=()=>readReport(outside,{staff:"s1"},rid);
 expect((await read()).view.reported).toMatchObject({deletedByPerson:true,status:"closed",bio:null});
 expect((await act.close(rid,"breach_action","reviewed")).answer).toBe("closed");
 await ticking;
 expect(warns).toEqual(["erase_failed"]);
 await holder.query("ROLLBACK");
 const pass=mustEndPasses({pool:jobs,config:suite.config,delivery:new Delivery(undefined)} as any,new AbortController().signal);
 await Promise.all([step.tick(),runSmallCleanOnce(jobs,warn),pass()]);
 await step.close();
 expect(warns).toEqual(["erase_failed"]);
 expect((await pool.query("SELECT * FROM messages")).rowCount).toBe(0);
 expect(await one(pool,"SELECT chat_erased_at IS NOT NULL AS erased FROM friendships")).toEqual({erased:true});
 expect((await read()).view).toMatchObject({preserved:true,message:{text:{unframed:"kept test message"}},result:{outcome:"breach_action"}});
 const old=await people.person(), newer=(await (await people.closing(old))()).json();
 expect(newer.accountId).toBeTruthy();
 expect(await act.ban(old.accountId,"rules")).toEqual({answer:"done",successor:newer.accountId});
 expect(await act.lift(old.accountId)).toEqual({answer:"done",successor:newer.accountId});
 expect(await act.closeAccount(old.accountId)).toEqual({answer:"already",successor:newer.accountId});
 for(const s of [id,a.sessionToken,a.handle,mid,fid,rid,invite.code,"sample bio","kept test message"])if(s)expect(logs.join("")).not.toContain(s);
 }finally{await holder.query("ROLLBACK");holder.release();await app.close();await outside.end();await jobs.end();await suite.close()}
});

it.each(["small","erase"])("rejected %s close still drains both and ends owned pool",async(fail)=>{
 const suite=await isolatedDatabase(),done:string[]=[];
 const sm=small.startSmallClean,er=erase.createEraseLoop;
 const wrap=(job:any,label:string)=>({...job,async close(){await job.close();done.push(label);if(label===fail)throw Error("probe")}});
 let pool:any;
 vi.spyOn(small,"startSmallClean").mockImplementation((...args)=>{pool=args[0];return wrap(sm(...args),"small")});
 vi.spyOn(erase,"createEraseLoop").mockImplementation(opts=>wrap(er(opts),"erase"));
 const app=buildApp({config:suite.config,maintenance:true,media:idleMedia,redisPrefix:suite.redisPrefix});
 try{await app.ready();await expect(app.close()).rejects.toThrow("probe");expect(done.sort()).toEqual(["erase","small"]);expect(pool.ended).toBe(true)}
 finally{vi.restoreAllMocks();await suite.close()}
});

it("late redis after timed out startup and close",async()=>{
 const suite=await isolatedDatabase();
 const pinged=Promise.withResolvers<void>(),pong=Promise.withResolvers<void>();
 vi.spyOn(Redis.prototype,"ping").mockImplementationOnce(async()=>{pinged.resolve();await pong.promise;return "PONG"});
 const start=vi.spyOn(small,"startSmallClean"),er=erase.createEraseLoop,called=vi.fn();
 vi.spyOn(erase,"createEraseLoop").mockImplementation(opts=>({...er(opts),start:called}));
 vi.useFakeTimers({toFake:["setTimeout","clearTimeout","setInterval","clearInterval"]});
 const app=buildApp({config:suite.config,pool:suite.pool,maintenance:true,media:idleMedia,redisPrefix:suite.redisPrefix});
 try{
 const ready=Promise.resolve(app.ready()).then(()=>true,()=>false);
 await pinged.promise;await vi.advanceTimersByTimeAsync(11000);expect(await ready).toBe(false);
 vi.useRealTimers();vi.useFakeTimers({toFake:["setInterval","clearInterval"]});
 await app.close();
 const timers=vi.spyOn(globalThis,"setInterval");
 pong.resolve();await new Promise(r=>setImmediate(r));
 expect(start).not.toHaveBeenCalled();expect(called).not.toHaveBeenCalled();
 console.log("late timers after completed close",timers.mock.calls.map(([fn,delay])=>[delay,String(fn).slice(0,60)]));
 expect(timers.mock.calls).toHaveLength(0);
 }finally{vi.useRealTimers();vi.restoreAllMocks();await suite.close()}
});

it("notice inventory, unknown dropped and wall clock independent",()=>{
 const expected="notice_dropped notice_job_failed notice_sweep_failed call_must_end_failed block_room_close_failed ring_sweep_failed talk_sweep_failed talk_event_failed talk_delete_failed friend_event_failed small_clean_failed erase_failed erase_waits_for_clock erase_late".split(" ");
 expect([...NOTICE_CODES].sort()).toEqual(expected.sort());
 const lines:string[]=[],log=createLogging(s=>lines.push(s));
 const clock=vi.spyOn(performance,"now").mockReturnValue(1);
 try{
 for(const code of NOTICE_CODES){log.warnNotice(code);log.warnNotice(code)}
 log.warnNotice("not_allowed" as any);log.logger.error({err:"test personal value"});
 expect(lines.map(l=>JSON.parse(l).error)).toEqual([...NOTICE_CODES,"internal"]);
 clock.mockReturnValue(60001);
 for(const code of NOTICE_CODES)log.warnNotice(code);
 expect(lines.length).toBe(29);
 }finally{vi.restoreAllMocks()}
})
