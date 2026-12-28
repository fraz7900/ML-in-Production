import {readFileSync,writeFileSync} from 'node:fs'
import {execFileSync,spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
process.chdir('projects/yaarian/services/backend')
const path='src/safety/erase/',map=path+'map.ts'
const scans=['ended.test.ts','f6b-hold.test.ts'].map(x=>path+x)
const originals=[map,...scans].map(x=>[x,readFileSync(x,'utf8')])
try{
 writeFileSync(map,'export const otherEnd = "LEAST(f.removed_at, a.closed_at, e.asked_at, a.barred_at)";\n')
 for(const file of scans)writeFileSync(file,execFileSync('git',['show','27f2f4440073a7f1bb05e019b8bc930d3cbaa705:projects/yaarian/services/backend/'+file]))
 const run=spawnSync('../../node_modules/.bin/vitest',['run','--no-fsModuleCache','--maxWorkers=1',...scans,'-t','flags any copy|only safety/erase/ended.ts'],{encoding:'utf8',env:{...process.env,YAARIAN_TEST_DATABASE:'yaarian_t052s1a_test',NO_COLOR:'1'}})
 console.log(run.stdout,run.stderr)
 assert.equal(run.status,1)
 assert.match(run.stdout+run.stderr,/2 failed/)
 assert.match(run.stdout+run.stderr,/AssertionError/)
}finally{for(const [f,t] of originals)writeFileSync(f,t)}
