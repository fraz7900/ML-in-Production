import {setup} from "./common.mjs";
import {setTimeout as sleep} from "node:timers/promises";
const {q,pool,report,schema}=await setup("cost");
try {
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult)
 SELECT 'a'||i,'h'||i,current_date,true FROM generate_series(0,9999) i;
 INSERT INTO friendships(id,account_a,account_b,since)
 SELECT 'f'||i,least(a,b),greatest(a,b),now()-interval '900h'
 FROM (SELECT i,'a'||(i%10000) a,'a'||((i+1+i/10000)%10000) b FROM generate_series(0,19999)i) x;
 ANALYZE accounts; ANALYZE friendships; ANALYZE consent_owners; ANALYZE pair_notice`);
const peer=await pool.connect();
try{
await peer.query("SET lock_timeout='200ms'");
await report();
async function bench(cmd){
 let done=false;const delays=[];let blocked=0;
 const watch=async()=>{while(!done){
   const start=performance.now();
   await peer.query("UPDATE accounts SET handle=handle WHERE id='a9999'");
   await peer.query("SELECT id FROM friendships WHERE id='f1' FOR UPDATE");
   delays.push(performance.now()-start);
   const {rows}=await peer.query("SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND application_name=$1 AND pid<>pg_backend_pid() AND cardinality(pg_blocking_pids(pid))>0",[schema]);
   blocked+=Number(rows[0].count);await sleep(2);
 }};
 const bg=watch();const t=performance.now();let answer;
 try{if(cmd)answer=await report(cmd);else await sleep(500)}finally{done=true}
 const ms=performance.now()-t;await bg;
 delays.sort((a,b)=>a-b);
 console.log({cmd,ms,n:delays.length,p50:delays[Math.floor(.5*delays.length)],p95:delays[Math.floor(.95*delays.length)],max:delays.at(-1),blocked,answer});
}
await bench(null);
for(const cmd of ['check','dry-run','check','dry-run']) await bench(cmd);
await q("UPDATE friendships SET removed_at=now()-interval '100h' WHERE id IN (SELECT 'f'||i FROM generate_series(0,999)i); ANALYZE friendships");
await bench("check");await bench("dry-run");
} finally {peer.release()}
}finally{await pool.end()}
