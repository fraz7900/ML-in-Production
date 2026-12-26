import {spawnSync} from 'node:child_process'
import {resolve} from 'node:path'
import {readFileSync,writeFileSync} from 'node:fs'
const dir=resolve('data/f6e-s')
const d='src/safety/erase/f6d.test.ts', e='src/safety/erase/f6e.test.ts'
const both='578: (runs|frees)'
writeFileSync(dir+'/marks.log','')
for(const [mode,filter,...files] of [
 ['clean','578:|780:|782:|753:|570:',d,e],
 ['replay','578: runs',d],
 ['old','578: sends',d],
 ['oldPlus','578: sends',d],
 ['plus','578: runs',d],
 ['lateCaller',both,d,e],
 ['wrongError',both,d,e],
 ['noLateRollback','578: releases|782:',d,e],
 ['wrongMonth','780:',e],
 ['shortHour','780:',e],
 ['firstAge','753:',e],
 ['equal','570:',e],
 ['lateSet','782:',e]
]){
 const r=spawnSync(process.execPath,['projects/yaarian/node_modules/vitest/vitest.mjs','run','--config',dir+'/vitest.config.mjs','--configLoader','runner','--no-fsModuleCache','--maxWorkers=1','--reporter=verbose',...files,'-t',filter],{encoding:'utf8',env:{...process.env,CASE:mode,NO_COLOR:'1'},timeout:30000})
 const log=r.stdout+r.stderr
 writeFileSync(dir+'/'+mode+'.log',log)
 const loaded=readFileSync(dir+'/marks.log','utf8').split('\n').some(s=>s.startsWith(mode+' '))
 console.log(mode,'loaded',loaded,'status',r.status,log.split('\n').filter(s=>/Tests  |AssertionError|FAIL |Duration /.test(s)).join(' ').slice(0,450))
 if(!loaded||mode==='clean'&&r.status!==0){console.log(log.slice(-2400));process.exitCode=1;break}
}
