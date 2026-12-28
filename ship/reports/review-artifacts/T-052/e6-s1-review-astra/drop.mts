import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
import pg from '../../projects/yaarian/node_modules/pg/lib/index.js'
import assert from 'node:assert/strict'
const url=new URL(readConfig({NODE_ENV:'test'}).DATABASE_URL)
assert.equal(url.hostname,'127.0.0.1')
url.pathname='/postgres'
const db=new pg.Client({connectionString:url.href})
await db.connect()
try {
 await db.query('DROP DATABASE yaarian_t052s1a_test')
 const r=await db.query("select datname from pg_database where datname='yaarian_t052s1a_test'")
 assert.equal(r.rowCount,0)
 console.log('yaarian_t052s1a_test dropped and verified absent')
}finally{await db.end()}
