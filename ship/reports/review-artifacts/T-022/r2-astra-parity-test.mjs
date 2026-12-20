// Run in projects/yaarian after a real local parity run. Set TREE to its retained
// hoisted scratch copy, GUARD_PROBE_SCRATCH and AUDIT to evidence file 14.
// Replay the successful frozen install using that same tree. No writes under node_modules.
import cp from 'node:child_process'
import fs from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {pathToFileURL} from 'node:url'
import assert from 'node:assert/strict'
import path from 'node:path'
const {TREE,AUDIT,GUARD_PROBE_SCRATCH}=process.env
assert.ok(TREE && AUDIT && GUARD_PROBE_SCRATCH)
process.env.CI='false'
process.env.PARITY_SCRATCH_PARENT=GUARD_PROBE_SCRATCH
const main=path.resolve('scripts/npm-signature-parity.mjs')
const audit=JSON.parse(fs.readFileSync(AUDIT))
const original=cp.spawnSync
let install=false, checked=false, audits=0
cp.spawnSync=(cmd,args,options)=>{
 if(cmd==='pnpm' && args[0]==='install'){
  assert.equal(fs.readFileSync(path.join(TREE,'pnpm-lock.yaml'),'utf8'),fs.readFileSync('pnpm-lock.yaml','utf8'))
  fs.symlinkSync(path.resolve(TREE,'node_modules'),path.join(options.cwd,'node_modules'),'dir')
  install=true
  return {status:0,stdout:'',stderr:''}
 }
 if(cmd==='npm' && args[0]==='audit'){
  audits++
  console.log('audit',audits,'returning exit 1 with expected output')
  return {status:1,stderr:'audit failed',stdout:args.includes('--json')?JSON.stringify(audit):'audited 1120 packages\n1120 packages have verified registry signatures'}
 }
 if(args.some(a=>a.includes('check-installed-builds')))checked=true
 return original(cmd,args,options)
}
syncBuiltinESMExports()
process.argv[1]=main
await import(pathToFileURL(main))
console.log({install,checked,audits})
assert.fail('parity returned success despite npm audit failure')

