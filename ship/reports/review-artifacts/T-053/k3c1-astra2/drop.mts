import assert from 'node:assert/strict'
import {createAppPool} from '../../projects/yaarian/services/backend/src/app.ts'
import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
const url=new URL(readConfig({NODE_ENV:'test'}).DATABASE_URL)
assert.equal(url.hostname,'127.0.0.1')
url.pathname='/postgres'
const db=createAppPool(url.href,1)
try{
 const count=async()=>Number((await db.query("select count(*) from pg_database where datname='yaarian_k3c1s_test'")).rows[0].count)
 assert.equal(await count(),1)
 assert.equal((await db.query("select pid from pg_stat_activity where datname='yaarian_k3c1s_test'")).rowCount,0)
 await db.query("DROP DATABASE yaarian_k3c1s_test")
 assert.equal(await count(),0)
 console.log('Verified absent: yaarian_k3c1s_test')
}finally{await db.end()}
