import {db} from "./base.mts"
import {eraseChatStep} from "../../projects/yaarian/services/backend/src/safety/erase/chat-step.ts"
const p=await db("sstep")
const q=async(sql)=>(await p.query(sql)).rows
await q(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,5)n;
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT 'f'||n,'1',n::text,now()-interval '90h',now()-interval '50h' FROM generate_series(2,5)n;
 INSERT INTO messages SELECT id,id,'1','copy',now() FROM friendships;
 UPDATE friendships SET removed_at=(SELECT line FROM erase_line) WHERE id='f2';
 CREATE FUNCTION before_delete() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN
 IF OLD.id='f3' THEN PERFORM pg_sleep(0.62); END IF;
 IF OLD.id='f4' THEN PERFORM pg_sleep(1.15); END IF;
 RETURN OLD; END$$;
 CREATE TRIGGER before_del BEFORE DELETE ON messages FOR EACH ROW EXECUTE FUNCTION before_delete();
 CREATE FUNCTION on_commit() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN
 IF OLD.id='f3' THEN PERFORM pg_sleep(0.62); END IF;
 IF OLD.id='f5' THEN RAISE EXCEPTION 'rollback'; END IF;
 RETURN OLD; END$$;
 CREATE CONSTRAINT TRIGGER on_del AFTER DELETE ON messages DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION on_commit()`)
let connects=0
const pool={async connect(){
 if(++connects===2)await q("UPDATE erase_line SET line=line+interval '1 microsecond'")
 return p.connect()
}}
console.log('crossing',await eraseChatStep(pool,'f2'))
for(const id of ['f3','f4','f5']){
 const t=performance.now()
 try{console.log(id,await eraseChatStep(p,id))}catch(e){console.log(id,e.code)}
 console.log('ms',Math.round(performance.now()-t))
}
console.log(await q("SELECT f.id,chat_erased_at IS NULL AS pending,m.id IS NOT NULL AS message FROM friendships f LEFT JOIN messages m ON f.id=m.id ORDER BY f.id"))
await q('ALTER TABLE messages DISABLE TRIGGER on_del')
console.log("retry",await eraseChatStep(p,'f5'),await eraseChatStep(p,'f5'))
await q("INSERT INTO messages SELECT 'large'||n,'f2','1','body',now() FROM generate_series(1,100000)n; ANALYZE messages")
const t=performance.now()
console.log('100k',await eraseChatStep(p,'f2'),Math.round(performance.now()-t))
console.log(await q("SELECT schemaname,relname,last_autoanalyze FROM pg_stat_user_tables WHERE schemaname IN ('sground','sfresh') AND relname IN ('accounts','messages')"))
console.log(await q("SELECT schemaname,tablename,attname FROM pg_stats WHERE schemaname IN ('sground','sfresh') AND ((tablename='accounts' AND attname='handle') OR tablename='accounts_handle' OR (tablename='messages' AND attname='text'))"))
await p.end()
