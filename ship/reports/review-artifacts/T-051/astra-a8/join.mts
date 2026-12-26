import {readFile,readdir} from 'node:fs/promises'
import assert from 'node:assert/strict'
import {testDatabaseUrl,isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts'
import {createAppPool} from '../../projects/yaarian/services/backend/src/app.ts'
import {migrate} from '../../projects/yaarian/services/backend/src/db.ts'
import {seedPracticeCall} from '../../projects/yaarian/services/backend/src/test-practice-call.ts'
import {reconcileAcceptedCalls} from '../../projects/yaarian/services/backend/src/calls/routes.ts'
import {mustEndPasses} from '../../projects/yaarian/services/backend/src/calls/must-end.ts'
import {Delivery} from '../../projects/yaarian/services/backend/src/delivery.ts'
const url=await testDatabaseUrl()
assert.equal(url.pathname,'/yaarian_astra_a8_test')
const path=new URL('../../projects/yaarian/services/backend/migrations/',import.meta.url)
const files=(await readdir(path)).sort()
const addPeople="INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT 'acct_'||md5(i::text),'person_'||i,now(),true FROM generate_series(1,20) i"
for(const base of [19,28]){
  const schema='a8_from_'+base+'_'+Date.now()
  const owner=createAppPool(url.href,1)
  await owner.query('CREATE SCHEMA '+schema)
  const scoped=new URL(url)
  scoped.searchParams.set('options','-c search_path='+schema)
  const pool=createAppPool(scoped.href,1)
  try {
    await pool.query("CREATE TABLE schema_migrations(filename text PRIMARY KEY)")
    for(const f of files.filter(f=>Number(f.slice(0,3))<=base)){
      await pool.query("BEGIN")
      await pool.query(await readFile(new URL(f,path),'utf8'))
      await pool.query("INSERT INTO schema_migrations VALUES ($1)",[f])
      await pool.query("COMMIT")
    }
    await pool.query(addPeople)
    await pool.query("UPDATE accounts SET install_id=gen_random_uuid()")
    await pool.query("INSERT INTO friendships(id,account_a,account_b,since) SELECT 'f',min(id),max(id),now() FROM accounts")
    await pool.query("INSERT INTO messages SELECT 'm','f',min(id),'hello',now() FROM accounts")
    await pool.query("INSERT INTO reports(id,reporter,target,context,category,message_id,created_at,retain_until) SELECT 'r',max(id),min(id),'chat','spam','m',now(),now()+interval '30 days' FROM accounts")
    await migrate(pool)
    await migrate(pool)
    console.log(base,(await pool.query("SELECT count(install_hash) AS hashed,count(install_id) AS plain,(SELECT count(*) FROM schema_migrations) AS files,(SELECT count(*) FROM messages) AS messages,(SELECT count(*) FROM reports) AS reports,(SELECT count(*) FROM consent_owners) AS owners FROM accounts")).rows)
  } finally {await pool.end(); await owner.end()}
}
const suite=await isolatedDatabase()
try {
  const {pool}=suite
  console.log('empty', (await pool.query("SELECT count(*) FROM schema_migrations")).rows)
  await pool.query(addPeople)
  const persons=(await pool.query("SELECT id FROM accounts ORDER BY id LIMIT 2")).rows
  await pool.query("UPDATE call_kind_switches SET enabled=true WHERE kind='practice'")
  const {callId}=await seedPracticeCall(pool,persons[0].id,persons[1].id)
  await pool.query("UPDATE call_kind_switches SET enabled=false WHERE kind='practice'")
  const events=[]
  const delivery=new Delivery(undefined)
  delivery.event=async (_,e)=>{events.push(e.type)}
  const services={pool,config:{...suite.config,FRIEND_CALLS_ENABLED:false},delivery,media:{open:async()=>{events.push('open');return 'RM_ok'}}}
  const state=async()=>console.log((await pool.query("SELECT state, room_ready_at IS NOT NULL AS ready FROM calls WHERE id=$1",[callId])).rows,events)
  await state()
  await reconcileAcceptedCalls(services)
  await new Promise(resolve=>setTimeout(resolve,50))
  await state()
  await mustEndPasses(services,new AbortController().signal)()
  await state()
} finally {await suite.close()}
