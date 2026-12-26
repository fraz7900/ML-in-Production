import assert from 'node:assert/strict';
import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts';
import {createAppPool} from '../../projects/yaarian/services/backend/src/app.ts';
assert.equal(process.env.NODE_ENV,'test');
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_astra_a4_test');
const url=new URL(readConfig().DATABASE_URL);
assert.equal(url.hostname,'127.0.0.1');
url.pathname='/postgres';
const pool=createAppPool(url.href,1);
try {
  await pool.query('DROP DATABASE yaarian_astra_a4_test');
  assert.equal((await pool.query("SELECT 1 FROM pg_database WHERE datname='yaarian_astra_a4_test'")).rowCount,0);
  console.log('yaarian_astra_a4_test absent');
} finally {await pool.end()}
