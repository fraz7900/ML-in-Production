// From the backend. Transpile the exact git blobs and inject scripted dependencies.
const assert=require('node:assert/strict'),ts=require('../../projects/yaarian/node_modules/typescript'),{execFileSync}=require('node:child_process')
function compile(rev,file){
 const src=execFileSync('git',['show',rev+':projects/yaarian/services/backend/src/safety/erase/'+file+'.ts'],{encoding:'utf8'})
 const fn=new Function('exports','require',ts.transpile(src,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}))
 return deps=>{let out={}; fn(out,()=>deps);return out}
}
const base=compile('027bbe14','loop'),head=compile('67dcd35b','loop'),queue=compile('67dcd35b','queue')(),ended=compile('67dcd35b','ended')()
async function trace(code,mode,fail,stop,delay){
 let now=0,tick=0,n=0,loop,closing
 const log=[]
 const event=(name,...args)=>{
  log.push([tick,name,...args]);n++;now+=delay===n?110:1
  if(n===stop) closing=loop.close()
  if(n===fail)throw Error(name)
 }
 const pool={query:async(sql,params)=>{event('list',sql,params);return {rows:['a','b','c'].map(id=>({id,ended:'2026-01-01T00:00:00.123456Z'}))}}}
 const {createEraseLoop}=code({...queue,...ended,CHAT_ERASE_PAUSE_MS:20,advanceLine:async()=>{event('line');return {status:tick===3?'erase_waits_for_clock':'ok'}},
 one:async(_,sql)=>{event('late',sql);return tick===2},eraseChatStep:async(_,id)=>{event('step',id);return {status:['deleted_batch','not_due','erased','messages_remain','erased'][n%5]}}})
 loop=createEraseLoop({pool,mode,now:()=>now,warn:w=>log.push(w),budgetMs:100,pause:async ms=>{event('pause',ms);now+=ms}})
 for(tick=1;tick<=4;tick++){try{await loop.tick()}catch(e){log.push('rejected '+e.message)}await closing;now+=60000}
 await loop.close();return log
}
async function check(){
 let count=0,delta=[]
 for(const mode of ['off','chats'])for(let n=0;n<=28;n++)for(const [fail,stop,delay] of [[0,0,n],[0,n,0],[n,0,0],[n,0,n]]){
  const a=await trace(base,mode,fail,stop,delay),b=await trace(head,mode,fail,stop,delay)
  count++
  if(JSON.stringify(a)!==JSON.stringify(b))delta.push({mode,fail,stop,delay,old:a.map(v=>typeof v==='string'?v:v[1]),new:b.map(v=>typeof v==='string'?v:v[1])})
 }
 console.log('traces',count,'differences',delta.length)
 for(const d of delta)console.log(JSON.stringify(d))
 const close=delta.filter(d=>d.stop)
 const pauses=delta.filter(d=>d.new.includes('rejected pause'))
 console.log('close during late',close.length,'pause rejection',pauses.length)
 assert.equal(delta.length,close.length+pauses.length)
 for(const d of close)assert.deepEqual(d.old,[...d.new,'list'])
 const rows=Array.from({length:502},(_,i)=>({id:String(i),ended:'same'}))
 for(const drain of [true,false])for(const mode of ['throw','idle','more']){
  let time=0,good=0,next=0,failed=0,first=[]
  const q={drain,list:async m=>{let p=m?Number(m.id)+1:0;first.push(p);return [...rows.slice(p),...rows.slice(0,p)].slice(0,500)},step:async id=>{time++;if(id==='501'){good++;return 'did'}if(mode==='throw')throw Error();return mode}}
  const run=queue.createMinute([q,{list:async()=>{throw Error()}},{list:async()=>[rows[0]],step:async()=>{next++;return 'did'}}],{now:()=>time,pause:async()=>{time++},stopped:()=>false,failed:()=>failed++,everyKind:true,turnMs:40})
  for(let t=0;t<20;t++)await run(time+100)
  console.log({drain,mode,good,next,failed,first})
  assert.equal(next,20);assert.equal(good>0,!(drain&&mode==='more'))
 }
 for(const jump of [0,-1,10000]){
  let i=0,t=0
  const run=queue.createMinute([{list:async()=>[rows[0]],step:async()=>{t+=jump;i++;return 'more'}}],{now:()=>t,pause:async()=>{},stopped:()=>i>=10000,failed:()=>{},everyKind:true,turnMs:40})
  await run(100);console.log('clock increment',jump,'steps before return or forced stop',i)
 }
}
check().catch(e=>{console.error(e);process.exitCode=1})
