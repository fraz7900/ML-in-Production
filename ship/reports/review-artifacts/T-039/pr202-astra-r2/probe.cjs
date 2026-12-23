const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'../../projects/yaarian'),req=require('node:module').createRequire(root+'/package.json'),ts=req('typescript');
const read=f=>fs.readFileSync(root+'/'+f,'utf8');
function compile(src,imports={},globals={}) {
 const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
 const out={};
 new Function('require','exports','__dirname',...Object.keys(globals),js)(n=>imports[n]??req(n),out,root+'/apps/mobile/__tests__',...Object.values(globals));return out;
}
const script=read('scripts/phone-test-livekit.sh');
const fixture=read('apps/mobile/__tests__/phoneTestLiveKit.test.ts').split('describe("infra/')[0];
process.env.TMPDIR=__dirname;
let setup,tests={};
const h=compile(fixture+'\nexport {runScript,putContainer,readContainerRunning,FAKE_ID,OTHER_ID,box,EXPECTED_PORTS};',{},{
 beforeEach:f=>setup=f,afterEach:()=>{},describe:(n,f)=>f(),it:(n,f)=>tests[n]=f,expect:req('expect').expect});
function fresh(contents=script){setup();assert(fs.existsSync(h.box.binDir+'/docker'));fs.writeFileSync(h.box.script,contents)}
const run=(cmd,opts={})=>h.runScript([cmd],opts);
fresh();
for(const id of ['x',h.FAKE_ID+'\n'+h.OTHER_ID,h.FAKE_ID+'x',' '+h.FAKE_ID]){
 const r=run('stop',{FAKE_FORCE_PS_ID:id});assert.equal(r.status,1);assert.equal(r.trace.length,1);
}
h.putContainer(h.FAKE_ID,{project:'yaarian-phone-test\n'});assert.equal(run('stop',{FAKE_FORCE_PS_ID:h.FAKE_ID}).status,1);
h.putContainer(h.FAKE_ID,{service:'livekit\n'});assert.equal(run('stop').status,1);
h.putContainer(h.FAKE_ID);
for (const cmd of ['stop','check']) {
 const r=run(cmd,{FAKE_FORCE_PS_ID:h.FAKE_ID,FAKE_FORCE_PS_EXIT:'1'});assert.equal(r.status,1);assert.equal(r.trace.length,1);
}
const docker=h.box.binDir+'/docker';
fs.writeFileSync(docker,fs.readFileSync(docker,'utf8').replace('json_env "PATH=', 'json_env "LIVEKIT_CONFIG=$config" "PATH='));
assert.equal(run('check').status,1);assert(h.readContainerRunning(h.FAKE_ID));
console.log('ps failures, labels, duplicate config refused');
fresh();
for(const code of ['0','1','2','11','127']){
 const r=run('start',{FAKE_PORT_PROBE_EXIT:code});assert.equal(r.status,1);assert.equal(r.trace.length,1)
}
assert.equal(run('start',{PHONE_TEST_LOCK_FILE:h.box.root}).status,1);
assert.equal(run('start').status,0);assert.equal(run('start').status,3);
console.log('lock open error, port statuses, sequential starts passed');
h.putContainer(h.FAKE_ID,{service:'other'});
console.log('project with other service only',run('start').status);
fresh();h.putContainer(h.FAKE_ID);
fs.writeFileSync(h.box.binDir+'/grep','#!/bin/bash\nexit 2\n',{mode:0o755});
const scan=run('stop');assert.equal(scan.status,1);assert.match(scan.output,/Do not share/);assert(h.readContainerRunning(h.FAKE_ID));assert(scan.trace.some(t=>t.startsWith('docker logs')));
console.log('grep failure reached scan and retained container');
for(const [name,from,to] of [
 ['control','#!/usr','#!/usr'],
 ['prefix','matches[0] !== `LIVEKIT_CONFIG=${expected}`','!matches[0].startsWith(`LIVEKIT_CONFIG=${expected}`)'],
 ['ignore inspect','"$2" 2>/dev/null','"$2" 2>/dev/null || true'],
 ['ignore port','| LC_ALL=C sort)','| LC_ALL=C sort || true)']
]){
 assert(script.includes(from));fresh(script.replace(from,to));
 let caught=false;
 try{Object.entries(tests).find(([n])=>n.includes('221/222'))[1]()}catch(e){if(!e.matcherResult)throw e;caught=true}
 console.log(name,caught?'caught':'passed');assert.equal(caught,name!=='control');
}
const media=read('scripts/e2e-media.ts'),suite=read('scripts/e2e-media-tcp.test.ts');
function probe(content){
 const m=compile(content);const failed=[];let count=0;
 const helpers=compile(suite+'\nexport {run,side,tcp,grown,goodAfter};',{'./e2e-media.js':m,'node:test':{test:(n,f)=>{count++;try{f()}catch{failed.push(n)}}}});
 return {...helpers,count,failed};
}
const {run:verify,side,tcp,grown,goodAfter,failed,count}=probe(media);
assert.deepEqual(failed,[]);console.log('media control',count);
for(const [name,from,to] of [
 ['tones',/assert\(results.every.*audioFailure\);/,''],
 ['disconnect tones',/assertTonesHeard\(results\);/,''],
 ['local',/assert.equal\(localProtocol,.*;/,''],
 ['growth',/sidePairDeltaSent > 0n && sidePairDeltaReceived > 0n/,'true'],
 ['sent only',/sidePairDeltaSent \+ pairAudioCounterSkewBytes >= sideAudioDeltaSent/,'true']
]){
 assert(from.test(media));console.log(name,probe(media.replace(from,to)).failed.join(',')||'survived')
}
const rows=[
[8705,7629,7589,6733],[8690,7282,7574,6414],[8715,7638,7599,6742],
[7885,8457,6733,7589],[7825,8442,6414,7574],[7894,8467,6742,7599],
[8711,7873,7595,6977],[8129,8463,6977,7595],[8711,7494,7595,6626],
[7742,8463,6626,7595],[8717,7498,7601,6630],[7746,8469,6630,7601]];
const b=side([tcp]);
const sample=(sent,recv,as,ar)=>goodAfter({...tcp,sent:tcp.sent+BigInt(sent),received:tcp.received+BigInt(recv)},{audioSentBytes:1000n+BigInt(as),audioReceivedBytes:1000n+BigInt(ar)});
for(const row of rows)verify(b,sample(...row));
for(const i of [0,1]){
 const gaps=rows.map(r=>r[i]-r[i+2]);console.log('pair minus audio',i,Math.min(...gaps),Math.max(...gaps));
 const row=[7000,7000,7000,7000];row[i]-=256;verify(b,sample(...row));row[i]--;
 const other=goodAfter({...tcp,id:'new',sent:1n,received:1n});
 assert.throws(()=>verify(b,sample(...row),b,other),/fell below/);
 assert.throws(()=>verify(b,goodAfter(),b,sample(...row)),/fell below/);
 assert.throws(()=>verify(b,goodAfter({...tcp,id:'new',[i?'sent':'received']:0n})),/retired pair/);
}
console.log('skew, sides, retirement passed');
const partial=b.filter(x=>x.stats.case==='inboundRtp');
console.log('RTP-only subscriber',verify(b,goodAfter(),partial,partial));
const quiet={...tcp,id:'q',nominated:false,sent:0n,received:0n};
const before=side([tcp,{...quiet,nominated:true}]);
const tiny=side([{...tcp,sent:tcp.sent+1n,received:tcp.received+1n},quiet],{audioSentBytes:8000n,audioReceivedBytes:8000n,audioSentPackets:40n,audioReceivedPackets:40n});
console.log('nomination lost, pair still present',verify(before,tiny));
