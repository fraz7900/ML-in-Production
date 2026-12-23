import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {mkdtemp, writeFile, readdir, copyFile, mkdir} from 'node:fs/promises'
import {expect,it} from 'vitest'
import {migrate} from './src/db.js'
import {isolatedDatabase} from './src/test-db.js'
import {Pool} from 'pg'

async function fresh(fn) {
  const suite=await isolatedDatabase()
  const dir=await mkdtemp(join(process.cwd(),'probe-'))
  const schema='probe_'+dir.split('-').pop().toLowerCase()
  await suite.pool.query('CREATE SCHEMA '+schema)
  const url=new URL(suite.config.DATABASE_URL)
  url.searchParams.set('options','-c search_path='+schema)
  const pool=new Pool({connectionString:url.href,max:1})
  const other=new Pool({connectionString:url.href,max:1})
  try {await fn({dir,pool,other,url:pathToFileURL(dir+'/')})}
  finally {
    await Promise.all([pool.end(),other.end()])
    await suite.pool.query('DROP SCHEMA '+schema+' CASCADE')
    await suite.close()
  }
}
it('reads the directory actually enumerated even without trailing slash',()=>fresh(async({dir,pool})=>{
  const child=join(dir,'migrations')
  await mkdir(child)
  await writeFile(join(child,'001_one.sql'),'CREATE TABLE intended(n int)')
  await writeFile(join(dir,'001_one.sql'),'CREATE TABLE unrelated(n int)')
  await migrate(pool,pathToFileURL(child))
  const result=await pool.query("SELECT filename,to_regclass('intended')::text AS intended,to_regclass('unrelated')::text AS unrelated FROM schema_migrations")
  expect(result.rows).toEqual([{filename:'001_one.sql',intended:'intended',unrelated:null}])
}))
it('resumes each real prefix on another pool',()=>fresh(async({dir,pool,other,url})=>{
  const files=(await readdir('migrations')).sort()
  for (const [i,file] of files.entries()){
    await copyFile(join('migrations',file),join(dir,file))
    await migrate(i%2?pool:other,url)
    expect((await pool.query("select filename from schema_migrations order by filename")).rows.map(r=>r.filename)).toEqual(files.slice(0,i+1))
  }
  await migrate(other)
}),60000)
it('no checkout on invalid names', async()=>{
  for(const bad of ['009_.sql','123_abc.sql\n','123_abc.sql\r','１２３_x.sql','030_é.sql','123_a.sql.sql','000_a.SQL','001_a.sql\n002_b.sql','.foo','_abc.sql']){
    const dir=await mkdtemp(join(process.cwd(),'probe-'))
    await writeFile(join(dir,bad),'SELECT 1')
    let n=0
    await expect(migrate({connect(){n++; throw Error('touched')}},pathToFileURL(dir+'/'))).rejects.toThrow(bad)
    expect(n).toBe(0)
  }
})
it('rolls back DDL and writes, releases client, never tries third, retries',()=>fresh(async({dir,pool,url})=>{
  await writeFile(join(dir,'000__.sql'),'CREATE SEQUENCE attempted; CREATE TABLE t(n int); INSERT INTO t VALUES (1)')
  await writeFile(join(dir,'007_fail.sql'),'UPDATE t SET n=2; CREATE TABLE bad(n int); SELECT 1/0')
  await writeFile(join(dir,'999_last.sql'),"SELECT nextval('attempted')")
  await expect(migrate(pool,url)).rejects.toMatchObject({code:'22012'})
  expect(pool.idleCount).toBe(1)
  expect((await pool.query("SELECT n, is_called, to_regclass('bad') AS bad FROM t,attempted")).rows).toEqual([{n:1,is_called:false,bad:null}])
  await writeFile(join(dir,'007_fail.sql'),'UPDATE t SET n=2')
  await migrate(pool,url)
  expect((await pool.query("SELECT n, is_called FROM t,attempted")).rows).toEqual([{n:2,is_called:true}])
}))
it('two servers racing on non-idempotent inserts',()=>fresh(async({dir,pool,other,url})=>{
  await pool.query('CREATE TABLE log(n int, pid int default pg_backend_pid())')
  console.log((await pool.query('show transaction_isolation')).rows)
  for(let i=0;i<6;i++)await writeFile(join(dir,'00'+i+'_write.sql'),'SELECT pg_sleep(0.04); INSERT INTO log(n) VALUES ('+i+')')
  await Promise.all([migrate(pool,url),migrate(other,url)])
  const rows=(await pool.query('select * from log order by n')).rows
  console.log(rows)
  expect(rows.map(r=>r.n)).toEqual([0,1,2,3,4,5])
}))
it('transaction control within SQL violates atomicity',()=>fresh(async({dir,pool,url})=>{
  await writeFile(join(dir,'001_a.sql'),'CREATE TABLE committed(n int); COMMIT; SELECT 1/0')
  await expect(migrate(pool,url)).rejects.toMatchObject({code:'22012'})
  expect((await pool.query("SELECT to_regclass('committed') AS leaked")).rows).toEqual([{leaked:null}])
}))
