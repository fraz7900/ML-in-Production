import {clockSample,lineSpans} from '../../projects/yaarian/scripts/phone-record-time.ts'
import {newTrack,recordText,takeDump} from '../../projects/yaarian/scripts/phone-record.ts'
import assert from 'node:assert/strict'
import {test} from 'node:test'
const epoch=1766500000000
const sample=(sent,offset,there=20,back=20)=>clockSample(((epoch+sent+there+offset)/1000).toFixed(9),sent,sent+there+back)
const line=(t,arrived,offset=0,n=1)=>({line:{v:1,k:'tap',b:'end',c:1,n,t},stamp:epoch+t+offset,arrived})
test('1601 a slow sample after the rollback defeats the 100 ms margin',()=>{
 const samples=[sample(0,0),sample(10000,0),sample(20000,-3000,800,20),sample(30000,-3000)]
 // Phone clock moved back at 10050. First line of app start at 10100.
 const [at]=lineSpans([line(10100,10140,-3000)],samples)
 console.log('truth 10100',at)
 assert.ok(!at || at.from<=10100 && at.to>=10100)
})
test('1601 last line before a single observed rollback arrives in a bundle',()=>{
 const samples=[sample(0,0),sample(10000,0),sample(20000,-3000),sample(30000,-3000)]
 // Clock is changed at 19000. Phone wrote the tap at 18000 and nothing else after it.
 const [,at]=lineSpans([line(5000,5030),line(18000,21040,0,2)],samples)
 console.log('truth 18000',at)
 assert.ok(!at || at.from<=18000 && at.to>=18000)
})
test('1602 computer suspends at 12000 for 30 seconds',()=>{
 const track=newTrack({index:1,apiLevel:'34',androidVersion:'14',serial:'x',abi:'x'})
 track.samples.push(sample(0,0),sample(10000,0),sample(20000,30000),sample(30000,30000))
 track.lines.push(line(9900,9930))
 takeDump(track,{from:11900,to:12100},{recording:'no',mode:'normal',speakerOff:'yes'})
 const r=JSON.parse(recordText({start:0,startWall:epoch,now:31000,nowWall:epoch+61000,proof:'b',commit:'abc',tracks:[track],server:{lastRead:null,changes:[],reason:'none'}},'ended by hand'))
 const p=r.phones[0]
 console.log(r.lasted,p.clock.jumped,p.lines[0].at,p.dumps[0])
 assert.ok(p.dumps[0].to>=42 || p.dumps[0].failed)
})
test('1603 offset drifts out and back within 500 ppm over missed clock samples',()=>{
 // first and last sample 100 s apart, peak offset 24 ms after 50 s
 const samples=[sample(0,0,5,5),sample(100000,0,5,5)]
 // The phone's elapsed timer and wall clock both follow the phone oscillator.
 const tap=line(50000,50050,24,2)
 tap.line.t+=24
 const [,at]=lineSpans([line(1,31),tap,line(100000,100030,0,3)],samples)
 console.log('truth 50000',at)
 assert.ok(!at || at.from<=50000 && at.to>=50000)
})
