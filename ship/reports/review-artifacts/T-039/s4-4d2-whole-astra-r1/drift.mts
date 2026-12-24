import {readFileSync,writeFileSync} from 'node:fs'
import {showRecord} from '../../projects/yaarian/scripts/phone-show.ts'
import {recordText,newTrack} from '../../projects/yaarian/scripts/phone-record.ts'
import {lineSpans,fit} from '../../projects/yaarian/scripts/phone-record-time.ts'
import {random} from '../../projects/yaarian/scripts/phone-world.ts'
const load=()=>JSON.parse(readFileSync(new URL('H.json',import.meta.url),'utf8'))
const r=load(), b=r.phones[1]
const tr=newTrack({index:2,apiLevel:'34',serial:'x',androidVersion:'14',abi:'x'})
tr.uid=10234
const epoch=Date.parse(r.start), rate=1.00049
const instant=t=>epoch+t*rate
for(let t=0;t<=450000;t+=10000) tr.samples.push({at:t,phone:instant(t),offset:{from:instant(t)-t-8,to:instant(t)-t+8}})
const old=b.lines.filter(x=>x.line.k==='reading'&&x.line.c===1).at(-1)
const n=old.line.n+1
const tap=r.phones[0].lines.find(l=>l.line.b==='end')
tap.arrived=tap.at.to=315.005
b.lines.splice(n-1,0,{line:{...old.line,t:314929,s:304,up:{proto:'udp',port:17881},bytesDown:30500,bytesUp:30500,energy:305}})
tr.lines=b.lines.map(({line},i)=>({stamp:instant(line.t),arrived:line.t+6,line:{...line,n:i+1,t:Math.round(line.t*rate)}}))
const rec=JSON.parse(recordText({start:0,startWall:epoch,tracks:[tr],server:{reason:'',changes:[],lastRead:null},proof:'b',commit:'abc1234',now:450000,nowWall:epoch+450000},'ended by hand'))
Object.assign(b,{clock:rec.phones[0].clock,lines:rec.phones[0].lines,widestLine:rec.phones[0].widestLine})
b.log.readers[0].lines++
const text=JSON.stringify(r), show=showRecord(text)
console.log(b.lines[n-1], r.phones[0].lines.find(l=>l.line.b==='end'),show.filter(l=>l.trim().startsWith('!!')||l.includes('overall')||l.includes('2 transport')))
writeFileSync(new URL('drift.json',import.meta.url),text)
writeFileSync(new URL('drift.txt',import.meta.url),show.join('\n'))
const u=random(34762)
let wrong=0,marked=0,seen=0,none=0
for(let k=0;k<1000;k++){
 const start=epoch+u()*8000,rate=1+(u()-.5)*.001
 const stamp=t=>start+rate*t
 const samples=[]
 for(let t=0;t<450000;t+=10000){
   if(u()<.25)continue
   const when=t+u()*800,phone=stamp(when)
   const next={at:t,phone,offset:{from:phone-when-u()*600,to:phone-t}}
   if(samples.length&&!fit(samples.at(-1),next))marked++
   samples.push(next)
 }
 const truth=[],lines=[]
 let delay=0
 for(let n=0;n<90;n++){
  const t=5000*n+1000
  const late=n%45===0?0:u()*500
  truth.push(t)
  delay=Math.max(t+late+u()*15000,delay)
  lines.push({stamp:stamp(t+late),arrived:delay,line:{n:n%45+1,t:Math.round((t%225000)*rate)}})
 }
 lineSpans(lines,samples).forEach((s,i)=>{if(!s){none++;return}seen++;if(s.from>truth[i]||s.to<truth[i])wrong++})
}
console.log({seen,none,wrong,marked})
