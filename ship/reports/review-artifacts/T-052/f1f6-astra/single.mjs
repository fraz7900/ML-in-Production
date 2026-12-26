import {spawnSync} from "node:child_process"
import {fileURLToPath} from 'node:url'
import {writeFileSync} from "node:fs"
const scratch=fileURLToPath(new URL('.',import.meta.url))
const cwd=fileURLToPath(new URL('../../projects/yaarian/services/backend/', import.meta.url))
const cases={
 "F1-10ms":["line"],
 "F2-reject-equality":["reports-by-line"],
 "F3-no-recount":["chat-step"],
 "F6-newest-first":["loop","closings"],
 "F6-no-start":["loop","closings"]
}
for(const [fault,files] of Object.entries(cases)){
const env={...process.env,ONLY_FAULT:fault,DEPLOY_ENV:"test",YAARIAN_TEST_DATABASE:"yaarian_f1f6s_test",YAARIAN_DB_TESTS:"1"}
delete env.DATABASE_URL
delete env.REDIS_URL
const run=spawnSync("../../node_modules/.bin/vitest",["run","--maxWorkers=1","--no-file-parallelism","--no-cache","--configLoader","native","--config",scratch+"faults.mjs",...files.map(f=>"src/safety/erase/"+f+".test.ts"),"-t","^(?!.*runs dist)"],{cwd,env,encoding:"utf8"})
writeFileSync(scratch+fault+".log",run.stdout+run.stderr)
console.log(fault,run.status)
}
