import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts'
import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
import {runDatabaseConfig} from '../../projects/yaarian/scripts/phone-record-io.ts'
import {createRequire} from 'node:module'
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const {Client}=createRequire(new URL('../../projects/yaarian/package.json',import.meta.url))('pg')
const source=readFileSync('projects/yaarian/scripts/phone-recorder.ts','utf8')
const sql=source.match(/const SERVER_SQL = "([^"]+)"\s*\+ "([^"]+)"/).slice(1).join('')
try{
 const u=new URL(readConfig().DATABASE_URL)
 assert.equal(u.hostname,'127.0.0.1')
 assert.equal(u.port,'5432')
 const db=await isolatedDatabase()
 try{
 const cfg=runDatabaseConfig('yaarian_e2e_'+'a'.repeat(24))
 const url=new URL(db.config.DATABASE_URL)
 url.searchParams.set('options',url.searchParams.get('options')+' '+cfg.options)
 const reader=new Client({...cfg,connectionString:url.href})
 await reader.connect()
 try{
 assert.equal((await reader.query('show transaction_read_only')).rows[0].transaction_read_only,'on')
 const check=async (blocks,...states)=>{
 const {rows}=await reader.query(sql)
 assert.deepEqual(rows.map(r=>r.state),states)
 for(const r of rows){assert.equal(r.blocks,blocks);assert.deepEqual(Object.keys(r),['blocks','state','created_at','accepted_at'])}
 console.log(blocks,states)}
 await check(0,null)
 const write=s=>db.pool.query(s)
 await write("insert into accounts(id,handle,terms_version,declared_adult) values ('a','aaa',current_date,true),('b','bbb',current_date,true); insert into friendships(id,account_a,account_b,since) values('f','a','b',now())")
 await write("insert into calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at,accepted_at) values('one','f','a','b','ended',now()-interval '1 minute',now(),now())")
 await check(0,'ended')
 await write("insert into calls(id,friendship_id,caller,callee,state,created_at,ring_expires_at,accepted_at) values('two','f','a','b','accepted',now(),now(),now())")
 await check(0,'ended','accepted')
 await write("update calls set state='ended'; insert into blocks values('a','b')")
 await check(1,'ended','ended')
 await write("update blocks set blocker='b',target='a'")
 await check(1,'ended','ended')
 }finally{await reader.end()}
 }finally{await db.close()}
}catch(e){console.log(e.code??e.name);process.exitCode=1}
