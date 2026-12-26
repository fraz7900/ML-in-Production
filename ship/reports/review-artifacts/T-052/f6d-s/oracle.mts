import {db} from './base.mts'
import {transact} from '../../projects/yaarian/services/backend/src/db.ts'
import {eraseChatStep} from '../../projects/yaarian/services/backend/src/safety/erase/chat-step.ts'
const p=await db('soracle')
try{
await p.query(`CREATE TABLE tbl (id int PRIMARY KEY);
CREATE FUNCTION defer_sleep() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN PERFORM pg_sleep(1.5); RETURN NEW; END$$;
CREATE CONSTRAINT TRIGGER defer_trig AFTER INSERT ON tbl DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION defer_sleep()`)
const checker=await p.connect()
let pid
const start=performance.now(),ms=()=>Math.round(performance.now()-start)
try{await transact(p,async db=>{
pid=db.processID
await db.query("INSERT INTO tbl VALUES (1)")
await db.query("SELECT pg_sleep(0.35)")
},{statementTimeoutMs:1000,transactionTimeoutMs:1000})}catch(e){console.log('caller',ms(),e.message)}
await checker.query("BEGIN")
await checker.query("SET LOCAL lock_timeout=500")
console.log('checker selected',(await checker.query("SELECT id FROM tbl WHERE id = 1 FOR UPDATE")).rows,ms())
await checker.query("ROLLBACK")
console.log('writer',(await checker.query("SELECT state,query,wait_event FROM pg_stat_activity WHERE pid=$1 AND datname=current_database()",[pid])).rows,ms())
await new Promise(r=>setTimeout(r,1050))
console.log('committed',(await checker.query("SELECT id FROM tbl")).rows,ms())
checker.release()
await p.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES ('1','user1',now(),true),('2','user2',now(),true);
UPDATE erase_line SET line=now()-interval '55 hours';
INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT 'f','1','2',now()-interval '70 hours',line FROM erase_line`)
console.log('control at line',await eraseChatStep(p,'f'))
const mutant={async connect(){const c=await p.connect()
return {release:e=>c.release(e),query:(sql,args)=>c.query(sql.includes('UPDATE friendships f')?sql.replace(" < "," <= "):sql,args)}}}
console.log('equalOnly at line',await eraseChatStep(mutant,'f'))
}finally{await p.end()}
