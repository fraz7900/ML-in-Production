import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const read=name=>JSON.parse(readFileSync(new URL(name+'.json',import.meta.url)))
function median(v){v.sort((a,b)=>a-b);return +((v[(v.length-1)>>1]+v[v.length>>1])/2).toFixed(4)}
const compare=[]
for(const trial of ['prior','extra']){
 const replies=read(trial+'-responses'), pairs=read(trial+'-pairs')
 const v3=replies.filter(r=>r.route.startsWith('v3')).map(r=>r.ms)
 console.log(trial,'responses',replies.length,'v3',v3.length,Math.min(...v3),Math.max(...v3))
 compare.push(replies.map(({ms,...rest})=>rest))
 for(const key of new Set(pairs.map(p=>p.route))){
  const t=pairs.filter(p=>p.route===key).map(p=>p.t)
  const delta=t.map(([a,b])=>b-a)
  console.log(key,t.length,'unknown med',median(t.map(p=>p[0])),'removed med',median(t.map(p=>p[1])),'paired delta',median([...delta]),'positive',delta.filter(d=>d>0).length,'by order',...[0,1].map(x=>median(delta.filter((_,i)=>i%2===x))))
 }
}
assert.deepEqual(compare[0],compare[1])
console.log('status/body/headers (excluding Date) match base')

