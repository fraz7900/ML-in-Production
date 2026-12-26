import pg from '../../projects/yaarian/node_modules/pg/lib/index.js'
import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
import assert from 'node:assert/strict'
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_e6r2_test')
const url=new URL(readConfig().DATABASE_URL)
assert.equal(url.hostname,'127.0.0.1')
url.pathname='/postgres'
const db=new pg.Client({connectionString:url.href,connectionTimeoutMillis:2000,statement_timeout:14000})
await db.connect()
try {
 await db.query("DROP DATABASE IF EXISTS yaarian_astra_e6r2_test")
 assert.equal((await db.query("select from pg_database where datname='yaarian_astra_e6r2_test'")).rowCount,0)
 console.log('absent')
} finally {await db.end()}
