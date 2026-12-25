// From services/backend with NODE_ENV=test and YAARIAN_TEST_DATABASE=yaarian_astra_a1_test
import {run,assert,randomUUID,createInvitation,input,registrar,digest,until} from "./live.mts";
import {transactWithin} from "../../projects/yaarian/services/backend/src/budget.ts";
import {keyHolds,lockAccountForStatus,transact} from "../../projects/yaarian/services/backend/src/db.ts";
import {closeAccount} from "../../projects/yaarian/services/backend/src/auth/close-account.ts";
await run(async({pool,services,query,kill,victim}:any)=>{
 const sig=new AbortController().signal;
 const register=registrar(services);
 const guard=await pool.connect();
 const lock=18171717;
 await query("CREATE FUNCTION hold_commit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_advisory_xact_lock(18171717); RETURN NEW; END $$");
 await query("CREATE CONSTRAINT TRIGGER hold_commit AFTER INSERT ON sessions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION hold_commit()");
 const normal:string[]=[];
 let firstId="";
 try{
 for(const cut of ["baseline",...Array.from({length:11},(_,i)=>i+1),"in commit","after commit"]){
   const code=await createInvitation(pool,180);
   const phone=randomUUID(),request=input(phone,code);
   const count=async()=>Number((await query("SELECT count(*) FROM invitations WHERE code_hash=$1",[digest(code)]))[0].count);
   let reached=false;
   let seq=0;
   const contenders:Promise<any>[]=[];
   const launch=()=>{for(let i=0;i<7;i++) contenders.push(register(input(randomUUID(),code),sig).then(x=>x,err=>err.code))};
   const waiting=async(n:number)=>until(async()=>Number((await query("SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE 'DELETE FROM invitations%'"))[0].count)>=n,"queued claims "+n);
   const wrapped={connect:async()=>{
     const c=await victim.connect();
     const pid=c.processID;
     return {release:(e:any)=>c.release(e),query:async(sql:string,args:any[])=>{
       const step=++seq;
       const name=sql.trim().replace(/\s+/g," ").split(" ").slice(0,3).join(" ");
       if(cut==="baseline")normal.push(name);else assert.equal(normal[step-1],name);
       if(sql==="COMMIT"&&cut==="in commit"){
         await guard.query("BEGIN");
         await guard.query("SELECT pg_advisory_xact_lock($1)",[lock]);
         const committing=c.query(sql).catch((e:any)=>e);
         await until(async()=>!!(await query("SELECT 1 FROM pg_stat_activity WHERE pid=$1 AND datname=current_database() AND query='COMMIT' AND wait_event_type='Lock'",[pid])).length,"blocked COMMIT");
         launch(); await waiting(7);
         await kill(pid); reached=true;
         await guard.query("ROLLBACK");
         throw await committing;
       }
       const answer=await c.query(sql,args);
       if(cut===step||cut==="after commit"&&sql==="COMMIT"){
         if(step>=5&&sql!=="COMMIT"){launch();await waiting(7)}
         await kill(pid); reached=true;
         if(sql==="COMMIT")throw Object.assign(Error("discard successful acknowledgement"),{code:"08006"});
       }
       return answer;
     }};
   }};
   const outcome=await registrar({...services,pool:wrapped} as any)(request,sig).then(x=>x,err=>({kind:"error",code:err.code}));
   if(cut==="baseline"){assert.equal(outcome.kind,"created");assert.equal(normal.length,12);console.log(normal);firstId=outcome.response.accountId;continue}
   assert.ok(reached);assert.equal(outcome.kind,"error");
   if(!contenders.length){assert.equal(await count(),cut==="after commit"?0:1);launch()}
   const replies=await Promise.all(contenders);
   const wins=replies.filter(x=>x.kind==="created");
   assert.equal(wins.length,cut==="after commit"?0:1);
   assert.ok(replies.every(x=>x.kind==="created"||x==="invitation_required"));
   assert.equal(await count(),0);
   const mine=await query("SELECT id FROM accounts WHERE install_hash=$1",[digest(phone)]);
   assert.equal(mine.length,cut==="after commit"?1:0);
   if(cut==="after commit"){
     assert.equal((await register(request,sig)).kind,"created");
     assert.equal((await query("SELECT status FROM accounts WHERE id=$1",[mine[0].id]))[0].status,"closed");
   }
   console.log(cut,"contender wins",wins.length,"original persisted",mine.length);
 }
 assert.deepEqual(await query("SELECT (SELECT count(*)::int FROM accounts WHERE status='active') AS active,(SELECT count(*)::int FROM sessions) AS sessions"),[{active:14,sessions:14}]);
 // One retry is already queued on the first claim when that connection dies.
 const retryCode=await createInvitation(pool,90),same=input(randomUUID(),retryCode);
 const c=await victim.connect();
 try{
   await c.query("BEGIN");
   await c.query("DELETE FROM invitations WHERE code_hash=$1",[digest(retryCode)]);
   const retry=register(same,sig);
   await until(async()=>!!(await query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))",[c.processID])).length,"same phone retry");
   await kill(c.processID);assert.equal((await retry).kind,"created");
 }finally{c.release(true)}
 console.log("queued retry passed");
 for(const budget of [false,true]){
   let kept:any;
   const op=async(db:any)=>{
     const key=await lockAccountForStatus(db,firstId);
     kept={key,db};
     const pid=(await db.query("SELECT pg_backend_pid() pid")).rows[0].pid;
     await kill(pid);
     await guard.query("BEGIN");
     assert.equal((await guard.query("SELECT pg_try_advisory_xact_lock(0,lock_seq) ok FROM accounts WHERE id=$1",[firstId])).rows[0].ok,true);
     await guard.query("ROLLBACK");
     console.log("after disconnect, inside callback",budget,keyHolds(key!,db));
     await closeAccount({db,deliver:()=>{},services} as any,key!,{onlyIf:"not-closed",heldCall:"skip",between:"nothing",mark:"none",erase:"nothing"});
   };
   await assert.rejects(budget?transactWithin(victim,5000,op):transact(victim,op));
   assert.ok(kept);assert.equal(keyHolds(kept.key,kept.db),false);
   assert.equal((await query("SELECT status FROM accounts WHERE id=$1",[firstId]))[0].status,"active");
   assert.equal((await victim.query("SELECT 1 AS n")).rows[0].n,1);
 }
 }finally{await guard.query("ROLLBACK");guard.release()}
});
