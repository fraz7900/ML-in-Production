import {db} from './base.mts'
import {transact} from '../../projects/yaarian/services/backend/src/db.ts'
import {advanceLine} from '../../projects/yaarian/services/backend/src/safety/erase/line.ts'
import {createEraseLoop} from '../../projects/yaarian/services/backend/src/safety/erase/loop.ts'
import assert from 'node:assert/strict'
import {setTimeout as sleep} from 'node:timers/promises'
await import('./holds.mts')
await import('./b.mts')
const p=await db('sreview')
await p.query(`
CREATE TABLE parent(id int primary key);
INSERT INTO parent VALUES(1);
CREATE TABLE child(id int references parent(id) DEFERRABLE INITIALLY DEFERRED);
CREATE TABLE target(v int);
INSERT INTO target VALUES(0);
CREATE TABLE events(v int);
CREATE FUNCTION more() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN INSERT INTO events VALUES(NEW.v); RETURN NEW; END$$;
CREATE CONSTRAINT TRIGGER more AFTER UPDATE ON target DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION more();
CREATE FUNCTION later() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN IF NEW.v=2 THEN PERFORM 1 FROM parent FOR UPDATE; END IF; RETURN NEW; END$$;
CREATE CONSTRAINT TRIGGER later AFTER INSERT ON events DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION later();`)
const holder=await p.connect(),waiter=await p.connect(),observer=await p.connect()
let releases=[],sqls=[],pid,lag=0,fail,delay=false
const wrapped={async connect(){
 const c=await p.connect()
 pid=c.processID
 return new Proxy(c,{get(t,k){
 if(k==='release')return e=>{releases.push(e?.message??'clean');c.release(e)}
 if(k==='query')return async req=>{
 sqls.push(req.text)
 try{
 const r=await t.query(req)
 if(delay && req.text.startsWith('SET LOCAL'))await sleep(lag)
 return r
 }catch(e){fail=e;throw e}
 }
 return t[k]
 }})
}}
for(const [v,ms] of [[1,0],[2,0],[3,0],[1,430]]){
 releases=[];sqls=[];lag=ms;delay=false;fail=null
 await holder.query('BEGIN')
 await holder.query('SELECT id FROM parent FOR UPDATE')
 let waiting,start
 const tx=transact(wrapped,async c=>{
 start=performance.now()
 await c.query('UPDATE target SET v=$1',[v])
 if(v!==2)await c.query('INSERT INTO child VALUES($1)',[v===3?999:1])
 waiting=waiter.query('SELECT v FROM target FOR UPDATE').then(r=>[Math.round(performance.now()-start),r.rows[0].v])
 await c.query("SELECT pg_sleep(0.20)")
 delay=true
 },{transactionTimeoutMs:1000,statementTimeoutMs:1000}).catch(e=>e)
 let both=false,blocked=false
 for(let i=0;i<150;i++){
 await sleep(6)
 if(!waiting)continue
 const row=(await observer.query("SELECT $1::int=ANY(pg_blocking_pids($2)) AS outerwait,$3::int=ANY(pg_blocking_pids($1)) AS innerwait",[pid,waiter.processID,holder.processID])).rows[0]
 blocked ||= row.outerwait
 if(row.outerwait&&row.innerwait){both=true;break}
 if(v===3&&blocked)break
 }
 const err=await tx, [free,value]=await waiting
 const c=await p.connect()
 const state=(await c.query("SELECT (SELECT v FROM target) AS val,(SELECT count(*)::int FROM child) AS children,(SELECT count(*)::int FROM events) AS events, current_setting('statement_timeout') AS cap")).rows[0]
 console.log({v,lag,blocked,both,free,value,code:err.code,original:err===fail,releases,reused:pid===c.processID,state,sqls})
 assert(blocked && (both||v===3));assert.equal(value,0);assert.equal(err,fail);assert.equal(err.code,v===3?'23503':'57014')
 assert.deepEqual(releases,['clean']);assert.equal(pid,c.processID);assert.equal(state.val+state.children+state.events,0)
 assert.deepEqual(sqls.slice(-2),['SET CONSTRAINTS ALL IMMEDIATE','ROLLBACK'])
 if(!lag)assert(free<1350)
 c.release();await holder.query('ROLLBACK')
}
holder.release();waiter.release();observer.release()
delay=false;releases=[];sqls=[]
console.log('advanceLine', (await advanceLine(wrapped)).status,sqls.map(s=>s.trim().split(' ')[0]),releases)
assert.deepEqual(sqls.map(s=>s.trim().split(' ')[0]),['BEGIN','WITH','COMMIT'])
assert.deepEqual(releases,['clean'])
const dates=['1999-12-31T23:59:59.999998Z','1999-12-31T23:59:59.999999Z','1999-12-31T23:59:59.999999Z','2000-01-01T00:00:00.000000Z','2000-01-01T00:00:00.000001Z','2000-01-01T00:00:00.000010Z','2021-01-01T00:00:00.100000Z']
const ids=['7','2','4','6','3','1','5']
await p.query("INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT n::text,'name'||n,now(),true FROM generate_series(1,8)n")
for(const [i,id] of ids.entries())await p.query("INSERT INTO friendships(id,account_a,account_b,since,removed_at) VALUES($1,'1',$2,'1998-01-01',$3)",[id,String(i+2),dates[i]])
await p.query(`CREATE FUNCTION stop_update() RETURNS trigger LANGUAGE plpgsql AS $$BEGIN RAISE EXCEPTION 'keep due'; END$$;
CREATE TRIGGER keep_rows BEFORE UPDATE ON friendships FOR EACH ROW EXECUTE FUNCTION stop_update()`)
const c=await p.connect()
for(const [style,zone,size] of [['SQL, MDY','Asia/Shanghai',1],['Postgres, DMY','Asia/Kolkata',2],['German, DMY','Pacific/Chatham',3],['ISO, YMD','America/New_York',4]]){
 await c.query("SET DateStyle TO '"+style+"';SET TIME ZONE '"+zone+"'")
 const attempts=[],pages=[]
 const pool={async connect(){
 const t=await p.connect()
 return new Proxy(t,{get(t,k){
 if(k==='query')return req=>{if(req.text.includes("DELETE FROM messages"))attempts.push(req.values[0]);return t.query(req)}
 if(k==='release')return t.release.bind(t)
 return t[k]
 }})
 },async query(sql,args){
 const r=await c.query(sql,args)
 if(sql.includes('AS ended'))pages.push(...r.rows)
 return r
 }}
 const loop=createEraseLoop({pool,mode:'chats',candidateLimit:size,warn:()=>{}})
 for(let n=0;n<14;n+=size)await loop.tick()
 await loop.close()
 console.log(style,zone,size,attempts.join(''),pages.slice(0,7))
 assert.deepEqual(attempts.slice(0,14),ids.concat(ids))
 assert.deepEqual(pages.slice(0,14).map(r=>r.ended),dates.concat(dates))
}
c.release();await p.end()
await import('./cases.mts')
