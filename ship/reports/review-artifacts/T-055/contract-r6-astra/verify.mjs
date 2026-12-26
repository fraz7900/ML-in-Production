import {readFileSync} from 'node:fs'
import {bioProblem} from '../../projects/yaarian/packages/shared/dist/index.js'
import assert from 'node:assert/strict'
const rows=readFileSync('all.log','utf8').trim().split('\n')
const executed=readFileSync('executed.log','utf8').trim().split('\n').slice(-rows.length)
let missed=0
for(const [i,row] of rows.entries()){
 const [state,sample,...rest]=row.split(' ')
 assert.equal(sample,executed[i])
 const [name,changed]=JSON.parse(sample)
 const run=readFileSync(name+'.txt','utf8')
 const text=rest.join(' ')
 const actual=bioProblem(text)
 if(state==='caught'){
 assert(run.includes('AssertionError'))
 console.log('caught',name,run.split(' FAIL ')[1].split('\n')[0])
 }else if(name!=='control'){
 assert.match(run,/267 passed/)
 if(changed===actual)console.log('no witness',name)
 console.log('missed',name,text,actual,'->',changed)
 missed++
 }
}
console.log(rows.length-1,'mutations',rows.length-1-missed,'caught',missed,'missed')
