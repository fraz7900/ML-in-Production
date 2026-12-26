import {readFileSync} from 'node:fs'
import * as now from '../../projects/yaarian/packages/shared/dist/index.js'
import * as old from './old.mjs'
const root='/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-055/'
const lines=(name,part)=>readFileSync(root+name,'utf8').split(part+'\x60')[1].split('\x60')[0].split('\n')
const cases=lines('contract-r5-astra/extra.mjs','const cases=')
for(const prefix of ["Open ","My shifts: ","فارغ ","समय ","متاح ","ਸਮਾਂ "])
 for(const time of ["08:00-10:30","08:07-10:32","8-10","09-12","11.15–12.30"])
 for(const second of ["14:15-18:00","14:11-17:21","15-18"]) cases.push(prefix+time+", "+second)
for(const list of [lines('contract-r6-author/honest.mjs','const HONEST = '),lines('contract-r5-opus/honest.mjs','const MINE = '),cases]){
 let better=0,worse=0,refused=0
 for(const raw of list){
 const s=now.tidyBio(raw)
 const a=old.bioProblem(s),b=now.bioProblem(s)
 if(b)refused++
 if(a!==b){if(a)better++;else worse++;console.log(s,a,b)}
 }
 console.log({total:list.length,better,worse,refused})
}
