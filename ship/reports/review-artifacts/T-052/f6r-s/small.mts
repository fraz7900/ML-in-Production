import {db} from "./base.mts"
import {createEraseLoop} from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts"
const p=await db("ssmall")
await p.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,7)n;
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT n::text,'1',(n+1)::text,now()-interval '90h',now()-interval '65h' FROM generate_series(1,6)n;
 CREATE FUNCTION fail_first() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.id<'6' THEN RAISE EXCEPTION 'failed'; END IF; RETURN NEW; END$$;
 CREATE TRIGGER fail_first BEFORE UPDATE ON friendships FOR EACH ROW EXECUTE FUNCTION fail_first()`)
const pool={connect:()=>p.connect(),async query(sql,args){
 const result=await p.query(sql,args)
 if(sql.includes('UNNEST'))console.log('remembered',args[0],'selected',result.rows.map(r=>r.id))
 return result
}}
for(const maxFailedTracked of [2,5]){
 const loop=createEraseLoop({pool,mode:'chats',warn:console.log,candidateLimit:3,maxFailedTracked})
 for(let i=0;i<6;i++)await loop.tick()
 console.log(maxFailedTracked,(await p.query("SELECT chat_erased_at IS NOT NULL AS healthy_erased FROM friendships WHERE id='6'")).rows)
 await loop.close()
}
await p.end()
