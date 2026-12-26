import {db} from "./base.mts"
import {eraseChatStep} from "../../projects/yaarian/services/backend/src/safety/erase/chat-step.ts"
const p=await db("strace")
const q=(sql,...args)=>p.query(sql,...args)
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES('a','acct_a',now(),true),('b','acct_b',now(),true);
INSERT INTO friendships(id,account_a,account_b,since,removed_at) VALUES('f','a','b',now()-interval '90h',now()-interval '55h');
CREATE FUNCTION inside_update() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN PERFORM pg_sleep(0.72); RETURN NEW; END$$;
CREATE TRIGGER slow BEFORE UPDATE ON friendships FOR EACH ROW EXECUTE FUNCTION inside_update();
CREATE FUNCTION at_commit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE NOTICE 'deferred cap %',current_setting('statement_timeout'); PERFORM pg_sleep(0.81); RETURN NEW; END$$;
CREATE CONSTRAINT TRIGGER deferred_slow AFTER UPDATE ON friendships DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION at_commit() `)
const waiter=await p.connect()
const start=performance.now()
const elapsed=()=>Math.round(performance.now()-start)
console.log((await q("select version()")).rows)
const trace={async connect(){
 const c=await p.connect()
 c.once('notice',n=>console.log(n.message))
 return new Proxy(c,{get(t,k){
 if(k==='query')return r=>{console.log(elapsed(),r.text.trim().split("\n")[0],r.query_timeout);return t.query(r)}
 if(k==='release')return err=>{console.log('release',err?.message);t.release(err)}
 return t[k]
 }})
}}
const step=eraseChatStep(trace,'f').then(v=>console.log("step",elapsed(),v),e=>console.log("error",elapsed(),e.message))
await new Promise(r=>setTimeout(r,100))
const waiting=waiter.query("SELECT chat_erased_at IS NOT NULL AS stamped FROM friendships WHERE id='f' FOR UPDATE").then(v=>console.log("lock free",elapsed(),v.rows))
await new Promise(r=>setTimeout(r,100))
console.log("actual wait", (await q("SELECT cardinality(pg_blocking_pids($1)) AS blockers",[waiter.processID])).rows)
await Promise.all([waiting,step])
waiter.release()
console.log("retry",await eraseChatStep(p,'f').catch(e=>e.message))
await p.end()
