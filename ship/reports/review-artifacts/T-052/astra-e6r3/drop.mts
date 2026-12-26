import pg from '../../projects/yaarian/node_modules/pg/lib/index.js'
import { readConfig } from '../../projects/yaarian/services/backend/src/config.ts'
import assert from 'node:assert/strict'
const url=new URL(readConfig().DATABASE_URL)
assert.equal(url.hostname,'127.0.0.1')
url.pathname='/postgres'
const admin=new pg.Pool({connectionString:url.href,max:1,connectionTimeoutMillis:2500,statement_timeout:120000})
try {
  await admin.query('DROP DATABASE IF EXISTS yaarian_astra_e6r3_test')
  assert.equal((await admin.query("SELECT FROM pg_database WHERE datname='yaarian_astra_e6r3_test'")).rowCount,0)
  console.log('database absent')
} finally {await admin.end()}
