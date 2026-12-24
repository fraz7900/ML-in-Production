import {showRecord} from '../../projects/yaarian/scripts/phone-show.ts'
import {readFileSync,writeFileSync} from 'node:fs'
const src=readFileSync(new URL('H.json',import.meta.url),'utf8')
for(const c of ['last','before','gap','coverage','rise','same']){
 const r=JSON.parse(src),[a,b]=r.phones
 const readings=b.lines.filter(x=>x.line.c===2&&x.line.k==='reading')
 if(c==='last'){
   const l=readings.at(-1).line, prev=readings.at(-2).line
   for(const k of ['bytesUp','bytesDown','energy'])l[k]=prev[k]
   const n=readings.at(-1).line.n
   b.lines.find(x=>x.line.c===2&&x.line.p==='ended').line.why='lost'
   b.lines[n].line.n++
   b.lines.splice(n,0,{at:{from:430.138,to:430.225},stamp:430.2,arrived:430.225,line:{...l,s:30,n:n+1,t:430200,bytesUp:3000,bytesDown:3000,energy:30}})
   b.log.readers[0].lines++
 }
 if(c==='before'){
  b.dumps=b.dumps.filter(d=>d.to<424||d.from>430)
  b.dumps.push({from:424.96,to:426.3,recording:'yes',mode:'communication',speakerOff:'yes'},{from:426.5,to:430.1,recording:'yes',mode:'communication',speakerOff:'yes'})
  b.dumps.sort((x,y)=>x.from-y.from)
  console.log(b.dumps.filter(d=>d.to>=423&&d.from<432))
 }
 if(c==='gap'){
  b.dumps=b.dumps.filter(d=>d.to<12||d.from>18)
  b.dumps.push({from:17.99,to:18.1,recording:'yes',mode:'communication',speakerOff:'yes'})
  b.dumps.sort((x,y)=>x.from-y.from)
 }
 if(c==='coverage') b.dumps=b.dumps.filter(d=>d.from>10)
 if(c==='rise'){
   for(const {line} of a.lines)if(line.c===1&&line.s>=235)line.energy=235
   for(const {line} of a.lines)if(line.c===1&&line.s>=295)line.energy=300
 }
 if(c==='same') {
   const first={v:1,k:'tap',b:'start',c:null,n:1,t:42}
   a.lines.forEach(x=>x.line.n++)
   for(const t of [1,444])a.lines.push({stamp:t,arrived:t+.025,at:{from:t-.062,to:t+.025},line:first})
   a.lines.sort((x,y)=>x.stamp-y.stamp)
   a.log.readers[0].lines+=2
 }
 const txt=JSON.stringify(r)
 const out=showRecord(txt)
 for(const [ext,s] of [['txt',out.join('\n')],['json',txt]])writeFileSync(new URL(c+'.'+ext,import.meta.url),s)
 console.log(c,out.filter(x=>x.includes('!!')||x.includes('overall:')||x.includes('last readings before the Block')||x.includes('to the Block tap')||x.includes('outside calls')||x.includes('7 after')).slice(-11))
}
