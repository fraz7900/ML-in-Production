// Run from services/backend with the assigned test database only.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { isolatedDatabase } from '../../projects/yaarian/services/backend/src/test-db.ts'
import { migrate } from '../../projects/yaarian/services/backend/src/db.ts'
import { buildApp } from '../../projects/yaarian/services/backend/src/app.ts'
import { idleMedia } from '../../projects/yaarian/services/backend/src/pair-lock-harness.ts'
import { callPeople } from '../../projects/yaarian/services/backend/src/test-call-ends.ts'
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_a2_test')
const suite = await isolatedDatabase()
const {pool} = suite
const app=buildApp({config:suite.config,pool,redisPrefix:suite.redisPrefix,media:idleMedia})
try {
 const users=callPeople(app,pool)
 const p=await users.person()
 const bad="UPDATE accounts SET status='suspended', suspended_until='12026-01-01' WHERE id=$1"
 await assert.rejects(pool.query(bad,[p.accountId]),{code:'23514'})
 console.log('fresh 035 refused year 12026')
 // Recreate S1b in a separate schema, using the old predicate from 30dc09c6.
 const db=await pool.connect()
 try {
  await db.query('CREATE SCHEMA old_a2')
  await db.query('SET search_path=old_a2')
  await db.query('CREATE TABLE schema_migrations (filename text PRIMARY KEY)')
  for(const f of (await readdir('migrations')).sort()){
   if(f.slice(0,3)>'035') break
   let sql=await readFile('migrations/'+f,'utf8')
   if(f.startsWith('035')){
    sql=sql.split('  -- An end')[0]+"  AND (suspended_until IS NULL OR (status = 'suspended' AND isfinite(suspended_until)))) NOT VALID;"
   }
   await db.query('BEGIN')
   await db.query(sql)
   await db.query('INSERT INTO schema_migrations VALUES ($1)',[f])
   await db.query('COMMIT')
  }
 } finally {await db.query('RESET search_path'); db.release()}
 // Use a dedicated pool so the loader and the HTTP route both operate on old_a2.
 const {createAppPool}=await import('../../projects/yaarian/services/backend/src/app.ts')
 const url=new URL(suite.config.DATABASE_URL)
 url.searchParams.set('options','-c search_path=old_a2')
 const upgraded=createAppPool(url.href)
 const other=buildApp({config:{...suite.config,DATABASE_URL:url.href},pool:upgraded,redisPrefix:suite.redisPrefix+'old',media:idleMedia})
 try {
  await migrate(upgraded)
  const people=callPeople(other,upgraded)
  const u=await people.person()
  const {rows}=await upgraded.query("SELECT pg_get_constraintdef(oid) LIKE '%isfinite%' AS original FROM pg_constraint WHERE conrelid='accounts'::regclass AND conname='accounts_status_detail_check'")
  console.log('after migrate',rows)
  await upgraded.query(bad,[u.accountId])
  const status=await people.send('GET','/v1/account/status',u)
  console.log('status',status.statusCode,status.body)
  assert.equal(status.statusCode,200)
 } finally {await other.close();await upgraded.end()}
} finally {await app.close();await suite.close()}
