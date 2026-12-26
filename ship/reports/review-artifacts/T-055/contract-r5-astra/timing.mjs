// Local regression check against bio.test.ts budget. Fixed small cases only.
import {load} from './load.mjs'
import {bioProblem} from '../../projects/yaarian/packages/shared/dist/index.js'
const cases=['1:gg:gg:1','1:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:1','1:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:1','1:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:gg:1']
for(const [rev,check] of [['43390d9d',(await load('43390d9d')).bioProblem],['18fa131e',(await load('18fa131e')).bioProblem],['52d340eb',bioProblem]]){
 for(let n=0;n<10;n++)check(cases[0])
 const start=performance.now()
 for(const text of cases){
  const before=performance.now()
  for(let k=0;k<3;k++)check(text)
  console.log(rev,text.length,'ms/call',((performance.now()-before)/3).toFixed(3))
 }
 const elapsed=performance.now()-start
 console.log(rev,'12 calls',elapsed,'ms',elapsed<500?'within budget':'over budget')
}
