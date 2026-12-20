// From projects/yaarian/services/backend run NODE_ENV=test node --import tsx --test <absolute-path-to-this-file>
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {randomUUID} from 'node:crypto'
import {readdir,readFile} from 'node:fs/promises'
const root=process.cwd()
const {Pool}=createRequire(root+'/package.json')('pg')
const {isolatedDatabase}=await import(root+'/src/test-db.ts')
const {migrate,transact,lockMembership}=await import(root+'/src/db.ts')
const {activeFriendship}=await import(root+'/src/friends.ts')
async function fixture(t) {
  const db=await isolatedDatabase()
  const schema='rev_'+randomUUID().replaceAll('-','')
  await db.pool.query('CREATE SCHEMA '+schema)
  const url=new URL(db.config.DATABASE_URL)
  url.searchParams.set('options','-c search_path='+schema)
  const pool=new Pool({connectionString:url.href})
  t.after(async()=>{
    await pool.end()
    await db.pool.query('DROP SCHEMA '+schema+' CASCADE')
    await db.close()
  })
  await pool.query('CREATE TABLE schema_migrations(filename text PRIMARY KEY)')
  for(const f of (await readdir('migrations')).sort().filter(f=>/^\d{3}_[a-z_]+\.sql$/.test(f)&&f<'018')) {
    await pool.query(await readFile('migrations/'+f,'utf8'))
    await pool.query('INSERT INTO schema_migrations VALUES ($1)',[f])
  }
  await pool.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult) VALUES
    ('a','a',CURRENT_DATE,true), ('b','b',CURRENT_DATE,true), ('c','c',CURRENT_DATE,true);
    INSERT INTO friendships(id,account_a,account_b,since,warmed_up_at) VALUES ('f','a','b',now(),now());
    INSERT INTO consents VALUES ('f','a')`)
  return pool
}
async function waiting(pool,pid) {
  for(let i=0;i<250;i++){
    const {rows}=await pool.query(`SELECT pid FROM pg_locks WHERE NOT granted AND locktype='transactionid' AND $1=ANY(pg_blocking_pids(pid))`,[pid])
    if(rows.length) return rows[0].pid
    await new Promise(r=>setTimeout(r,10))
  }
}
test('018 overlapping a legacy change-only OFF',async t=>{
  const pool=await fixture(t)
  let migration
  const off=transact(pool,async db=>{
    await activeFriendship(db,'f','a')
    await db.query("DELETE FROM consents WHERE friendship_id='f' AND account_id='a'")
    const pid=(await db.query('SELECT pg_backend_pid() pid')).rows[0].pid
    migration=migrate(pool).then(()=>null,e=>e)
    const blocked=await waiting(pool,pid)
    if(blocked) console.log((await pool.query(`SELECT relation::regclass,mode,granted FROM pg_locks
      WHERE pid=$1 AND relation IN ('accounts'::regclass,'friendships'::regclass)`,[blocked])).rows)
    await db.query("UPDATE friendships SET consent_write_stamp_a=consent_write_stamp_a+1 WHERE id='f'")
  }).then(()=>null,e=>e)
  const errors=[await off,await migration].filter(Boolean)
  for(const e of errors) console.log(e.code,e.message,e.detail,e.where)
  assert.deepEqual(errors.map(e=>e.code),[])
})
