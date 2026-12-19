import {readFile,readdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {it,expect} from 'vitest';
import {migrate} from './db.js';
import {readConfig} from './config.js';
import {liveKitMedia,retryRoomCleanup} from './rooms/media.js';
import {buildApp} from './app.js';
it('Astra 005 through 008 upgrade and restart',async()=>{
  const config=readConfig(),url=new URL(config.DATABASE_URL);
  url.pathname='/yaarian_astra_k5ao';
  const schema='upgrade_'+randomUUID().replaceAll('-','');
  const admin=new Pool({connectionString:url.href});
  await admin.query('create schema '+schema); await admin.end();
  url.searchParams.set("options","-c search_path="+schema);
  config.DATABASE_URL=url.href;
  let pool=new Pool({connectionString:url.href});
  const q=async(s:string,args:any[]=[])=> (await pool.query(s,args)).rows;
  const media=liveKitMedia(config);
  const id='call_'+randomUUID().replaceAll('-','').slice(0,24);
  await q('create table schema_migrations(filename text primary key)');
  for(const file of (await readdir('migrations')).sort().filter(f=>/^00[1-7]_/.test(f))){
    await q(await readFile('migrations/'+file,'utf8')); await q('insert into schema_migrations values ($1)',[file]);
    if(file.startsWith('005')){
      await q(`insert into accounts(id,handle,declared_adult,terms_version) values ('a','aa',true,current_date),('b','bb',true,current_date);
      insert into friendships(id,account_a,account_b,since) values('f','a','b',now());
      insert into calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at) select x,'f','a','b','ended',now(),now() from unnest(array['legacy','only','${id}']) x;
      insert into room_cleanup(call_id,recheck_after,attempts) values ('legacy',now(),4),('only',null,3),('${id}',null,2)`);
    }
  }
  await q("insert into room_provisioning(call_id,nonce,kind) values ($1,'sentonce','repair')",[id]);
  await migrate(pool);await migrate(pool);
  const summary=()=>q("select nonce,provisioning_state,status,attempts from room_reconciliation order by attempts");
  const rows=await summary(); console.log(rows);
  expect(rows.map(r=>[r.nonce,r.provisioning_state,r.attempts])).toEqual([['sentonce','ambiguous',2],[null,null,3],['legacy:legacy','ambiguous',4]]);
  await expect(q("update room_provisioning set state='unexpected'")).rejects.toMatchObject({code:'23514'});
  await retryRoomCleanup({pool,media,config,warnRoomCleanup(){}});
  expect((await summary()).map(r=>r.nonce)).toEqual(['sentonce','legacy:legacy']);
  await pool.end();
  await media.open(id,'sentonce');
  pool=new Pool({connectionString:url.href});
  const app=buildApp({config,redisPrefix:schema,maintenance:true});
  try {
    await q("update room_cleanup set retry_at=now()");
    await app.ready();
    await expect.poll(async()=> (await summary()).map(r=>r.nonce),{timeout:6000}).toEqual(['legacy:legacy']);
    expect(await media.probe(id)).toBeNull();
    const sql=(await readFile('README.md','utf8')).split('WITH released AS (')[1].split('```')[0];
    for(let i=0;i<2;i++)await q('WITH released AS ('+sql,['legacy','legacy:legacy']);
    await expect.poll(summary,{timeout:6000}).toEqual([]);
    console.log("restart removed matching late room and retained legacy fence until explicit repeated release");
  } finally {await app.close();await media.close(id,[]);await pool.end()}
},20000);
