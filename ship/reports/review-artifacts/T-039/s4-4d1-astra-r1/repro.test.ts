// Run from projects/yaarian with node --import tsx --test --test-isolation=none --test-concurrency=1 ../../data/s4-4d1-astra-r1/repro.test.ts
// Invented lines and dumps only. Each case starts from the same known-good two-phone control.
import { it } from 'node:test'
import assert from 'node:assert/strict'
import { CLOCK, good, judge, phaseOf, readings, dumpsIn, ON, OFF, drop } from '../../projects/yaarian/scripts/phone-verdict-world.ts'
import { readAudioDump } from '../../projects/yaarian/scripts/phone-audio-dump.ts'
import { readPhoneStream } from '../../projects/yaarian/scripts/phone-line.ts'
import { phoneVerdict } from '../../projects/yaarian/scripts/phone-verdict.ts'

function probe(id, rule, expected, edit) {
  it(id, () => {
    const w = good()
    edit(w.phones[0],w)
    const result = judge(w)
    const r = result.rules[rule]
    console.log(id, 'overall',result.verdict,'rule',rule,r.verdict,r.sentence)
    if (expected === 'unproven') assert.notEqual(r.verdict,'PASS')
    else assert.equal(r.verdict,expected)
  })
}
it('control',()=>assert.equal(judge(good()).verdict,'PASS'))
const header = 'RecordActivityMonitor dump time: 1:00:00'
const config = (pack) => 'riid 7; active? true\nsession:9 -- source client=VOICE_COMMUNICATION, dev=x -- uid:1 -- patch:2 -- pack:'+pack+' -- format client=x -- silenced:false -- effects client='
const dump = (actual,tail) => readAudioDump(['Audio mode:','- Requested mode = MODE_NORMAL','- Actual mode = MODE_'+actual,header,tail].join('\n'),'our.app')
probe('1301 actual mode never normal',5,'unproven',p=>{
  dumpsIn(p,316000,330000,dump('IN_COMMUNICATION','\n'))
})
probe('1302 cut precisely before first recorder',5,'UNKNOWN',p=>{
  dumpsIn(p,316000,330000,dump('NORMAL',''))
})
probe('1303 active recorder with unresolved package',5,'UNKNOWN',p=>{
  dumpsIn(p,316000,330000,dump('NORMAL',config('')+'\n\n'))
})
probe('1304 first 15 s zero sent bytes',3,'FAIL',p=>{
  for (const r of readings(p).slice(0,3)) r.bytesUp=0
})
probe('1305 falling counter at second 304',3,'UNKNOWN',p=>{
  p.lines.push({...readings(p).at(-1),t:314000,s:304,bytesDown:1})
})
it('1306 End and Block on just one call',()=>{
  const w=good(),p=w.phones[0]
  for(const phone of w.phones) drop(phone,l=>l.c===2)
  p.lines.push({k:'tap',b:'block',t:315001,c:1})
  const phones = w.phones.map(({lines,dumps})=>({dumps,stream:readPhoneStream(lines.sort((a,b)=>a.t-b.t).map((line,i)=>({at:CLOCK+line.t,text:'YHARNESS1 '+JSON.stringify({v:1,n:i+1,...line})})))}))
  const result=phoneVerdict({phones,server:w.server,proof:'two-phones',calls:{main:1,block:1}})
  console.log('1306 overall',result.verdict,result.rules[6])
  assert.notEqual(result.verdict,'PASS')
})
probe('1307 ended line precedes tap in same ms',5,'unproven',p=>{
  drop(p,l=>l.b==='end')
  p.lines.push({k:'tap',b:'end',c:1,t:316000})
})
probe('1308 all messages two seconds late, release six seconds after tap',5,'unproven',(p,w)=>{
  for (const phone of w.phones) {
    for (const l of phone.lines) l.late=2000
    dumpsIn(phone,316000,321000,ON)
    dumpsIn(phone,431000,433000,ON)
  }
})
probe('1308 late delivery makes healthy in-call audio fail',4,'UNKNOWN',(p,w)=>{
  for (const phone of w.phones) for (const l of phone.lines) l.late=2000

})
probe('1309 no evidence ten seconds after ended',7,'UNKNOWN',(p,w)=>{
  for(const phone of w.phones) {
    phaseOf(phone,'ended',1).t=319000
    dumpsIn(phone,316000,319000,ON)
    dumpsIn(phone,326000,330000,null)
    // No data at or near end+10. Keep this case restricted to a missing observation below.
  }

})
probe('1310 incomplete proof B',6,'UNKNOWN',(p,w)=>{w.phones=[p]})
probe('1311 one delayed sample in five-second schedule',2,'PASS',p=>{
  const rs=readings(p)
  for(const r of rs.slice(48)) r.up=null
  // 48 distinct observations. The 21st fires 3 s late, then the next comes on schedule.
  Object.assign(rs[20],{t:118000,s:108})
})
probe('1312 waiting for ended inflates both durations',1,'unproven',(p,w)=>{
  p.lines.find(l=>l.b==='end').t=306000
  for(const phone of w.phones) {
    phaseOf(phone,'ended',1).t=310000
    drop(phone,l=>l.k==='reading' && l.t>=306000)
    dumpsIn(phone,307000,316000,OFF)
  }
})
probe('1313 known late release hidden by missing before evidence',6,'FAIL',p=>{
  dumpsIn(p,400000,430000,null)
  dumpsIn(p,431000,437000,ON)
})
it('1314 prefixed message beyond 400 characters',()=>{
  const text='YHARNESS1 {"v":1,"n":1,"t":1,"k":"phase","c":null,"p":"start","why":null}'.padEnd(401)
  assert.equal(readPhoneStream([{text,at:1}]).invalid,1)
})
it('1314 duplicate key hides invalid word',()=>{
  const text='YHARNESS1 {"v":1,"n":1,"t":1,"k":"phase","c":null,"p":"unlisted","p":"start","why":null}'
  assert.equal(readPhoneStream([{text,at:1}]).invalid,1)
})
probe('1315 only 14.1 seconds observed flat',3,'UNKNOWN',p=>{
  const plateau=readings(p).slice(20,24)
  plateau[0].t+=900
  for(const r of plateau) r.bytesDown=10500
})
it('1316 reordered lines are reported as app restart',()=>{
  const stream=readPhoneStream([1,3,2,4].map((n,i)=>({at:100+i,text:'YHARNESS1 '+JSON.stringify({v:1,n,t:n,k:'phase',p:['','start','registered','profile','found'][n],why:null,c:null})})))
  const result=phoneVerdict({phones:[{stream,dumps:[]}],server:{},proof:'tone-peer',calls:{main:1,block:2}})
  assert.doesNotMatch(result.rules[0].sentence,/started anew/)
})
it('privacy and stream controls',()=>{
  const line='YHARNESS1 {"v":1,"n":1,"t":1,"k":"phase","c":null,"p":"start","why":null}'
  const invalid='YHARNESS1 {"text":"invented-marker"}'
  const stream=readPhoneStream([line,line,invalid,line.slice(0,-1),'noise'].map((text,at)=>({text,at})))
  assert.deepEqual([stream.lines.length,stream.invalid,stream.restarted],[1,2,false])
  assert.doesNotMatch(JSON.stringify([stream,readAudioDump('invented-marker','our.app')]),/invented-marker/)
  assert.equal(dump('NORMAL',config('other.app')+'\n'+config('our.app')+'\n\n').recording,'yes')
  assert.equal(readAudioDump('mMode=0','our.app').mode,'unknown')
})

