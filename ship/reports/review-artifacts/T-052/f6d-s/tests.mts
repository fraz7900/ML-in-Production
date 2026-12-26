import {spawnSync} from 'node:child_process'
import {writeFileSync,readFileSync} from 'node:fs'
import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
const dir="data/f6d-s/"
const url=new URL(readConfig({DEPLOY_ENV:"test"}).DATABASE_URL)
if(url.hostname!=="127.0.0.1")throw Error()
url.pathname="/yaarian_f6ds_test"
for(const PLANT of process.argv.slice(2)){
 const tests=PLANT==="clean"?["f6c-d.test.ts","f6d.test.ts","f6d-guards.test.ts","join-db-expiry.test.ts"]:PLANT==="finalOnly"||PLANT==="firstOnly"?["f6d-guards.test.ts","chat-step.test.ts","f6c.test.ts"]:["f6d.test.ts"]
 const filter=/Group|Id|Tie/.test(PLANT)?'602:':/dry|due/.test(PLANT)?'750:':/Rollback|afterSet|Cap/.test(PLANT)?'578:':undefined
 const r=spawnSync(process.execPath,['projects/yaarian/node_modules/vitest/vitest.mjs','run','--config',dir+'vitest.config.mjs','--no-fsModuleCache','--maxWorkers=1',...tests,...(filter?['-t',filter]:[])],{encoding:'utf8',env:{PATH:process.env.PATH,HOME:process.env.HOME,DEPLOY_ENV:'test',NODE_ENV:'test',YAARIAN_TEST_DATABASE:'yaarian_f6ds_test',DATABASE_URL:url.href,PLANT:PLANT==='clean'?'':PLANT,NO_COLOR:'1'}})
 const log=r.stdout+r.stderr
 writeFileSync(dir+PLANT+'.log',log)
 console.log(PLANT,r.status,log.split('\n').filter(l=>/Tests |FAIL |Error:/.test(l)).slice(0,4))
 if(PLANT==='clean'&&r.status!==0)break
 if(PLANT!=='clean'&&!readFileSync(dir+'marks.log','utf8').includes(PLANT+' '))throw Error('no mark')
}
