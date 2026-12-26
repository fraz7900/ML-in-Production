// From projects/yaarian/services/backend, with node --import tsx
import {createRequire} from 'node:module'
import {spawnSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
const {Client}=createRequire(process.cwd()+'/package.json')('pg')
const dir=fileURLToPath(new URL('.',import.meta.url))
const url=new URL(readConfig({DEPLOY_ENV:'test'}).DATABASE_URL)
if(url.hostname!=='127.0.0.1'||!process.cwd().endsWith('/projects/yaarian/services/backend')) throw Error('wrong target')
url.pathname='/postgres'
const admin=new Client({connectionString:url.href,connectionTimeoutMillis:3000})
await admin.connect()
try {
 await admin.query('CREATE DATABASE yaarian_astra_a16_test')
 try {
 const env={...process.env,YAARIAN_TEST_DATABASE:'yaarian_astra_a16_test',YAARIAN_DB_TESTS:'1',DEPLOY_ENV:'test'}
 delete env.DATABASE_URL
 delete env.REDIS_URL
 const r=spawnSync('../../node_modules/.bin/vitest',['run','--config',dir+'config.mjs','--maxWorkers=1','--no-file-parallelism','--fsModuleCache=false','--reporter=verbose','src/staff/k3c1b.test.ts','src/staff/codes.test.ts','src/auth/account-status.test.ts','src/auth/invitations.test.ts'],{env,encoding:'utf8',timeout:230000})
 writeFileSync(dir+'results.log',r.stdout+r.stderr)
 console.log(r.status,r.error?.message,r.stdout.slice(-800),r.stderr.slice(-500))
 process.exitCode=r.status??1
 } finally {
 await admin.query('DROP DATABASE yaarian_astra_a16_test')
 console.log('Dropped yaarian_astra_a16_test')
 }
} finally {await admin.end()}
