// From root, after scan.mjs. Compare real sources with only comments changed.
import {readdirSync,readFileSync} from 'node:fs'
import * as before from './7fae2485.mts'
import * as after from '../../projects/yaarian/services/backend/src/lock-sites.ts'
const src='projects/yaarian/services/backend/src/'
const real=new Map(readdirSync(src,{recursive:true,encoding:'utf8'}).filter(x=>x.endsWith('.ts')&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(x)).map(x=>[x,readFileSync(src+x,'utf8')]))
for (const [file,needle,comment] of [
 ['staff/read.ts','SELECT a.id, CASE WHEN','-- Read only, do not update the account\n'],
 ['staff/read.ts','SELECT a.id, CASE WHEN','/* no UPDATE needed */ '],
 ['staff/read.ts','SELECT a.id, CASE WHEN','-- Read only; no update needed\n'],
 ['staff/read.ts','SELECT a.id, CASE WHEN','-- Read only; no changes needed\n'],
 ['auth/small-clean.ts',')\n       UPDATE account_erasures','-- Rows are locked; clear the expired hashes\n       '],
 ['auth/small-clean.ts',')\n       UPDATE account_erasures','-- Rows are locked, clear the expired hashes\n       '],
 ['auth/small-clean.ts','SKIP LOCKED','/* do not wait for another worker */ '],
 ['staff/read.ts','SELECT a.id, CASE WHEN','-- Does not check invitations\n']
]) {
 const sources=new Map(real)
 if(sources.get(file).split(needle).length!==2) throw Error('target missing or ambiguous')
 sources.set(file,sources.get(file).replace(needle,comment+needle))
 console.log(JSON.stringify({file,comment,before:before.s0Violations(sources),after:after.s0Violations(sources)}))
}
