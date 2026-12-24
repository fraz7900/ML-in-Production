import {showRecord} from '../../projects/yaarian/scripts/phone-show.ts'
import {readFileSync,writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const get=c=>JSON.parse(readFileSync(new URL(c+'.json',import.meta.url),'utf8'))
for (const c of ['last','before']){
 const control=get(c)
 const p=control.phones[1]
 if(c==='last'){
   const lines=p.lines.filter(x=>x.line.c===2&&x.line.k==='reading')
   const prev=lines.at(-3).line
   Object.assign(prev,{bytesUp:1800,bytesDown:1800,energy:18})
   console.log(lines.slice(-3).map(x=>[x.at,x.line.bytesUp]))
 } else {
   const d=p.dumps.find(d=>d.from===424.96)
   d.from=425.2
   // Same values except for the age of this dump. No changes to the previous observation.
 }
 const original=showRecord(JSON.stringify(get(c))), other=showRecord(JSON.stringify(control))
 writeFileSync(new URL(c+'-control.json',import.meta.url),JSON.stringify(control))
 console.log(c,original.filter(l=>!other.includes(l)),other.filter(l=>!original.includes(l)))
 assert.ok(!original.some(l=>l.trim().startsWith('!!')))
 if(c==='last')assert.deepEqual(other,original)
}
