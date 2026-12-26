import {spawnSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import {Pool} from 'pg'
const env={...process.env,YAARIAN_TEST_DATABASE:'yaarian_astra_a13_test',YAARIAN_DB_TESTS:'1',DATABASE_URL:'postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_astra_a13_test',REDIS_URL:'redis://127.0.0.1:6379'}
const admin=new Pool({connectionString:'postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/postgres'})
let created=false
try {
await admin.query('CREATE DATABASE yaarian_astra_a13_test')
created=true
for(const fault of ['', 'lost','who','reporter','limit','stale','hide','unknown']){
const r=spawnSync('projects/yaarian/node_modules/.bin/vitest',['run','--no-fsModuleCache','--config','data/astra-a13/review.config.mjs','--maxWorkers=1','--reporter=verbose'],{encoding:'utf8',env:{...env,A13_FAULT:fault,NO_COLOR:'1'}})
const output=r.stdout+r.stderr
writeFileSync('data/astra-a13/'+(fault||'head')+'.log',output)
if(!fault){console.log(output);if(r.status){process.exitCode=1;break}}
else {
const loaded=output.includes('A13 fault loaded '+fault)
console.log({fault,loaded,status:r.status},output.split('\n').filter(x=>x.includes('×')||x.includes('FAIL ')))
if(!loaded||!r.status)process.exitCode=1
}
}
}finally{if(created){await admin.query('DROP DATABASE yaarian_astra_a13_test');console.log('dropped yaarian_astra_a13_test')}await admin.end()}
