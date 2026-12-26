import {db} from './base.mts'
import {createEraseLoop} from '../../projects/yaarian/services/backend/src/safety/erase/loop.ts'
await import('./full.mts')
await import('./traced.mts')
const p=await db("smark")
await p.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,10)n;
 INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT n::text,'1',(n+1)::text,'2024-01-01','2025-03-04 01:00:00.123456+00'::timestamptz FROM generate_series(1,6)n;
 CREATE FUNCTION fail_first() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.id<'6' THEN RAISE EXCEPTION 'failed'; END IF; RETURN NEW; END$$;
 CREATE TRIGGER fail_first BEFORE UPDATE ON friendships FOR EACH ROW EXECUTE FUNCTION fail_first()`)
const c=await p.connect()
const pool={connect:()=>p.connect(),async query(sql,args){
 try{const r=await c.query(sql,args)
 if(sql.includes("AS ended"))console.log("mark",args,"page",r.rows.map(x=>x.id))
 return r}catch(e){console.log(e.message);throw e}
}}
for(const [zone,style] of [['Asia/Shanghai','SQL, MDY'],['Asia/Kolkata','Postgres, DMY'],['Asia/Shanghai','ISO, MDY']]){
 await c.query("SET TIME ZONE '"+zone+"'; SET DateStyle TO '"+style+"'")
 console.log(zone,style,(await c.query("SELECT removed_at::text,removed_at::text::timestamptz-removed_at AS diff FROM friendships LIMIT 1")).rows)
 const loop=createEraseLoop({pool,mode:'chats',candidateLimit:2,warn:console.log})
 for(let i=0;i<5;i++)await loop.tick()
 console.log('healthy', (await c.query("SELECT chat_erased_at IS NOT NULL AS stamped FROM friendships WHERE id='6'")).rows)
 await loop.close()
 await c.query("UPDATE friendships SET chat_erased_at=null WHERE id='6'")
}
c.release()
await p.end()
