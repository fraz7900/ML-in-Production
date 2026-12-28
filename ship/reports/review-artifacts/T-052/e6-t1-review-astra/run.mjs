import {spawnSync,spawn} from 'node:child_process'
import {resolve} from 'node:path'
import {writeFileSync,openSync} from 'node:fs'
const dir=resolve('../../../../data/t052-t1-a')
const bin='../../node_modules/.bin/vitest'
const args=['run','--maxWorkers','1','--no-fsModuleCache','--reporter=default']
const env={...process.env,DEPLOY_ENV:'test',YAARIAN_TEST_DATABASE:'yaarian_t052t1a_test',YAARIAN_DB_TESTS:'1',FORCE_COLOR:'0',T1_REPLY_LOG_DIR:dir}
const cases={
  stale:'chat GET answers 404 when its friendship',
  legacy:'v2 PUT answers 404 when S4',
  gone:'accept answers 404',
  schedule:'accept answers 404',
  drained:'accept answers 404',
  terminal:'review final terminal',
  terminalBase:'review final terminal',
  removed:'v2 confirm waits for an open',
  action:'preserves accept replies',
  forceOld:'legacy rise authorizer reads both',
  forceOne:'legacy rise authorizer reads both',
  forceTwo:'legacy rise authorizer reads both',
  proposalAuth:'calls/routes.ts#2',
  proposalT1:'call create|same status and body',
  base:'',
  prior:'review replies|review missing owner',
  extra:'review '
}
let other
if(process.argv.includes('all')){
  const fd=openSync(dir+'/calls.log','w')
  const test=spawn(bin,[...args,'src/calls-','src/room','src/call-refs','src/erase-migration'],{env,stdio:['ignore',fd,fd]})
  other=new Promise(ok=>test.once('exit',ok))
}
for(const trial of process.argv.includes('all')?Object.keys(cases):process.argv.slice(2)){
  const filter=cases[trial]
  if(filter===undefined)throw Error(trial)
  const file=trial==='proposalAuth'?'src/auth/suspended.test.ts':trial.startsWith('force')?'src/consent-legacy-rise-stamps.test.ts':'src/t1-ended-pair.test.ts'
  const res=spawnSync(bin,[...args,'--config',dir+'/config.mjs',file,...(filter?['-t',filter]:[])],{env:{...env,TRIAL:trial},encoding:'utf8'})
  const log=res.stdout+'\n'+res.stderr
  writeFileSync(dir+'/'+trial+'.log',log)
  const ok=['forceOne','prior','extra'].includes(trial)?res.status===0:res.status===1&&log.includes('AssertionError')
  console.log(trial,res.status,ok&&log.includes('LOADED '+trial)&&/Tests +\d+/.test(log)?'confirmed':'inspect',log.split('\n').filter(s=>/Tests +\d+|AssertionError/.test(s)).slice(0,3))
}
if(other)console.log('calls',await other)
