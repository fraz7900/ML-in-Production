import pg from '../../projects/yaarian/node_modules/pg/lib/index.js'
import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
import assert from 'node:assert/strict'
const url=new URL(readConfig({DEPLOY_ENV:'test'}).DATABASE_URL)
assert.equal(url.hostname,'127.0.0.1')
url.pathname='/postgres'
const pool=new pg.Pool({connectionString:url.href,max:1,statement_timeout:90000})
try{
 await pool.query('DROP DATABASE IF EXISTS yaarian_astra_a8_test')
 console.log((await pool.query("SELECT count(*) FROM pg_database WHERE datname='yaarian_astra_a8_test'")).rows)
}finally{await pool.end()}
