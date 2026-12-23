#!/usr/bin/env bash
# Run from repository root after npm ci --ignore-scripts and npm run build:shared in projects/yaarian.
# Uses only the test helper's database and fresh schemas. Requires the running test services.
set -eu
root="$PWD/projects/yaarian"
mkdir -p data
cd "$(mktemp -d data/pr187-probe-XXXXXX)"
ln -s "$root/node_modules" node_modules
ln -s "$root/services/backend/src" src
ln -s "$root/services/backend/migrations" migrations
cat > review.test.ts <<'TEST'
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
it('transaction control within SQL violates atomicity',()=>fresh(async({dir,pool,url})=>{
  await writeFile(join(dir,'001_a.sql'),'CREATE TABLE committed(n int); COMMIT; SELECT 1/0')
  await expect(migrate(pool,url)).rejects.toMatchObject({code:'22012'})
  expect((await pool.query("SELECT to_regclass('committed') AS leaked")).rows).toEqual([{leaked:null}])
}))
TEST
DEPLOY_ENV=test YAARIAN_DB_TESTS=1 node_modules/.bin/vitest run --no-fsModuleCache review.test.ts
