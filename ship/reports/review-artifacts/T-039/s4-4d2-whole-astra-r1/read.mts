import {good,readings,find,dumpsIn,CLOCK} from '../../projects/yaarian/scripts/phone-world.ts'
import {newTrack,takeDump,takeServerRead,recordText} from '../../projects/yaarian/scripts/phone-record.ts'
import {showRecord} from '../../projects/yaarian/scripts/phone-show.ts'
import {writeFileSync} from 'node:fs'
const save=(f,s)=>writeFileSync(new URL(f,import.meta.url),s)
for(const c of 'ABCDEFGH'){
 const w=good(3939),[p,q]=w.phones
 const at=t=>CLOCK+t
 const wall=1766500000000
 const server={lastRead:null,changes:[],reason:''}
 const read=(t,...states)=>takeServerRead(server,{from:at(t),to:at(t+10)},states.map((state,i)=>({state,created_at:new Date(wall+(i?398000:8000)),accepted_at:new Date(wall+(i?399000:9000))})),+(t>430000))
 read(0); read(12000,'accepted');read(314000,'accepted');read(316000,'ended');read(400000,'ended','accepted');read(428000,'ended','accepted');read(430500,'ended','ended');read(448000,'ended','ended')
 if(c==='A')for(const l of readings(q)) if(l.s<140) l.energy=0.05
 if(c==='B')dumpsIn(q,436000,439000,{mode:'communication'})
 if(c==='C')readings(p,2)[2].mic=false
 if(c==='D')for(const l of readings(p))if(l.t>=251000)l.energy=240
 if(c==='E')q.dumps.find(d=>d.from<at(315000)&&d.to>=at(315000)).audio={recording:'yes',mode:'communication',speakerOff:'no'}
 if(c==='F')for(const l of readings(p)) if(l.s===195) l.bytesUp=12
 if(c==='G')q.lines.push({...readings(q).at(-1),t:314500,s:303,up:{proto:'udp',port:17881},bytesUp:30300,bytesDown:30300})
 if(c==='H')for(const l of readings(p)) if(l.s%25===0) l.up=null
 const tracks=w.phones.map(({lines,dumps},i)=>{
 const tr=newTrack({index:i+1,serial:'FakeSerial',androidVersion:'14',apiLevel:'34',abi:'x'})
 tr.uid=10234
 for(let t=0;t<=450000;t+=10000)tr.samples.push({at:at(t),phone:wall+t,offset:{from:wall-CLOCK-12,to:wall-CLOCK+12}})
 tr.lines=lines.sort((a,b)=>a.t-b.t).map((l,i)=>({stamp:wall+l.t,arrived:at(l.t+25),line:{v:1,n:i+1,...l}}))
 for(const {from,to,audio} of dumps)takeDump(tr,{from,to},audio)
 tr.readers.push({from:CLOCK,to:at(450000),lines:lines.length,end:'ended by us'})
 return tr})
 const txt=recordText({startWall:wall,start:CLOCK,commit:'abc1234',proof:'b',tracks,server,now:at(450000),nowWall:wall+450000},'ended by hand')
 const out=showRecord(txt); save(c+'.json',txt);save(c+'.txt',out.join('\n'))
 if(c==='A')globalThis.base=out
 console.log(c,(c==='A'?out:out.filter(x=>!globalThis.base.includes(x))).join('\n'))
}
