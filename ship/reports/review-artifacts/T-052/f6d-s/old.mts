import {spawnSync} from 'node:child_process'
import {writeFileSync,readFileSync} from 'node:fs'
import {readConfig} from '../../projects/yaarian/services/backend/src/config.ts'
const dir="data/f6d-s/"
const url=new URL(readConfig({DEPLOY_ENV:"test"}).DATABASE_URL)
if(url.hostname!=="127.0.0.1")throw Error()
url.pathname="/yaarian_f6ds_test"
for(const PLANT of ['equalOnly','noTx','insertAgain','count','listOnly','askedA','closedB','askedB','closedA','removal']){
 const tests=["f6d-guards.test.ts",...(PLANT==="equalOnly"?["f6b-hold.test.ts","chat-step.test.ts","f6c.test.ts"]:[])]
 const filter=({equalOnly:"570:|boundary|598:|erases 1,200|appears",noTx:"570:",insertAgain:"564:",count:"753:",listOnly:"753:"})[PLANT]??"538:"
 const r=spawnSync(process.execPath,['projects/yaarian/node_modules/vitest/vitest.mjs','run','--config',dir+'old.config.mjs','--no-fsModuleCache','--maxWorkers=1',...tests,...(filter?['-t',filter]:[])],{encoding:'utf8',env:{PATH:process.env.PATH,HOME:process.env.HOME,DEPLOY_ENV:'test',NODE_ENV:'test',YAARIAN_TEST_DATABASE:'yaarian_f6ds_test',DATABASE_URL:url.href,PLANT:PLANT==='clean'?'':PLANT,NO_COLOR:'1'}})
 const log=r.stdout+r.stderr
 writeFileSync(dir+PLANT+'.log',log)
 console.log(PLANT,r.status,log.split('\n').filter(l=>/Tests |FAIL |Error:/.test(l)).slice(0,4))
 if(PLANT==='clean'&&r.status!==0)break
 if(PLANT!=='clean'&&!readFileSync(dir+'marks.log','utf8').includes(PLANT+' '))throw Error('no mark')
}
