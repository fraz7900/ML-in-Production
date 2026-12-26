/* From projects/yaarian: node --import tsx ../../data/j3e-s/run.mjs */
import {spawn,spawnSync} from 'node:child_process'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'
import {readFileSync,writeFileSync,appendFileSync} from 'node:fs'
import {registerHooks,stripTypeScriptTypes} from 'node:module'
import assert from 'node:assert/strict'
const dir='../../data/j3e-s/', src='../../projects/yaarian/services/backend/src/'
const db='yaarian_j3es_test'
const env={PATH:process.env.PATH,HOME:process.env.HOME,DEPLOY_ENV:'test',YAARIAN_TEST_DATABASE:db,YAARIAN_DB_TESTS:'1',YAARIAN_LOCK_SCAN_REPORT:'1'}
const log=(...msg)=>{console.log(...msg);appendFileSync(dir+'summary.log',msg.join(' ')+'\n')}
const mode=process.env.J3ES_MODE
if(mode==='fail'||mode==='hang'){
 // Preload only into my own index.ts process. Record the actual release and arrival at notice.close.
 registerHooks({load(url,ctx,next){
  if(!/src\/(app|auth\/revocations)\.ts($|\?)/.test(url))return next(url,ctx)
  let code=readFileSync(new URL(url),'utf8')
  const [target,change]=url.includes('/app.ts')?
    ['await notice.close();','process.send("notice"); await '+(mode==='fail'?'Promise.reject(Error("probe"));':'new Promise(()=>{});')]:
    ['this.client?.release(true);','if(this.client){this.client.release(true); process.send("released")}']
  assert(code.includes(target))
  return {format:'module',source:stripTypeScriptTypes(code.replace(target,change),{mode:'transform'}),shortCircuit:true}
 }})
}else if(mode==='orders')await orders()
else if(mode==='signals')await signals()
else await run()

async function orders(){
 const {buildApp,startServer}=await import(src+'app.ts')
 const {isolatedDatabase}=await import(src+'test-db.ts')
 const {Revocations}=await import(src+'auth/revocations.ts')
 let unhandled=0
 process.on('unhandledRejection',()=>unhandled++)
 const listen=Revocations.prototype.listen,close=Revocations.prototype.close
 for(const scenario of ['empty','checkout','between','many','double','gone','silent']){
  const suite=await isolatedDatabase()
  const app=buildApp({config:suite.config,redisPrefix:suite.redisPrefix,maintenance:true})
  const gate=Promise.withResolvers(),inside=Promise.withResolvers()
  let rev,leases=0,releases=0,late=0,queries=0,closes=0,opened=0,codes=[]
  Revocations.prototype.close=function(){closes++;rev=this;return close.call(this)}
  Revocations.prototype.listen=function(){
   if(!rev){
    rev=this
    const connect=this.pool.connect.bind(this.pool)
    this.pool.connect=async(...args)=>{
     if(this.closed)late++
     const c=await connect(...args)
     if(leases++)return c
     const release=c.release.bind(c),query=c.query.bind(c)
     c.release=(...a)=>{releases++;return release(...a)}
     if(scenario==='checkout'){inside.resolve();await gate.promise}
     c.query=async(sql,...a)=>{
      if(!String(sql).startsWith('LISTEN'))return query(sql,...a)
      queries++
      if(scenario==='silent'){c.connection.stream.pause();inside.resolve()}
      const result=await query(sql,...a)
      if(scenario==='between'&&queries===1){inside.resolve();await gate.promise}
      return result
     }
     return c
    }
   }
   return listen.call(this)
  }
  const port=await startServer(app,0)
  if(scenario!=='empty'){
   const made=await app.inject({method:'POST',url:'/v1/accounts',payload:payload()})
   assert.equal(made.statusCode,201)
   for(let i=0;i<(scenario==='many'?9:1);i++){
    const ws=new WebSocket('ws://127.0.0.1:'+port+'/v1/events',['yaarian.v1',made.json().sessionToken])
    ws.onclose=e=>codes.push(e.code)
    const ready=Promise.withResolvers()
    ws.onopen=()=>{opened++;ready.resolve()}
    ws.onerror=()=>ready.resolve()
    await Promise.race([ready.promise,inside.promise,sleep(8000,null,{ref:false}).then(()=>{throw Error('open timeout')})])
   }
   if(scenario==='gone'){
    rev.client.connection.stream.destroy()
    await sleep(100)
   }
  }
  const start=Date.now()
  const stop=()=>app.close().then(()=>'ok',e=>e.code||'error')
  const pending=[stop()]
  if(scenario==='double')pending.push(stop())
  await sleep(30)
  const marked=rev?.closed
  gate.resolve()
  const result=await Promise.race([Promise.all(pending),sleep(61000,'timeout',{ref:false})])
  const elapsed=Date.now()-start
  await sleep(120)
  console.log(scenario,JSON.stringify({result,elapsed,opened,codes,marked,closes,leases,releases,queries,late,unhandled}))
  if(result==='timeout')process.exit(2)
  await suite.close()
 }
}
function payload(){return {installId:crypto.randomUUID(),handle:'testj3es',clientVersion:'2.0.0',acceptedTermsVersion:'2026-12-16',declaredAdult:true}}
async function signals(){
 const {isolatedDatabase}=await import(src+'test-db.ts')
 for(const condition of ['normal','fail','hang']){
  const suite=await isolatedDatabase()
  const temp=createServer()
  temp.listen(0,'127.0.0.1')
  await once(temp,'listening')
  const port=temp.address().port
  await new Promise(r=>temp.close(r))
  const preload=condition==='normal'?[]:['--import',dir+'run.mjs']
  const child=spawn(process.execPath,['--import','tsx',...preload,'services/backend/src/index.ts'],{
   env:{...env,PORT:String(port),DATABASE_URL:suite.config.DATABASE_URL,J3ES_MODE:condition},
   stdio:condition==='normal'?['ignore','pipe','pipe']:['ignore','pipe','pipe','ipc']})
  const exited=once(child,'exit'),ready=Promise.withResolvers(),events=[]
  child.on('message',m=>events.push(m))
  child.stdout.on('data',d=>{if(String(d).includes('"commit"'))ready.resolve(true)})
  child.stderr.on('data',d=>{if(String(d).includes('runtime_failed'))events.push('runtime_failed')})
  try{
   assert.equal(await Promise.race([ready.promise,exited,sleep(15000,false,{ref:false})]),true)
   const reply=await fetch('http://127.0.0.1:'+port+'/v1/accounts',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload())})
   assert.equal(reply.status,201)
   const ws=new WebSocket('ws://127.0.0.1:'+port+'/v1/events',['yaarian.v1',(await reply.json()).sessionToken])
   ws.onclose=e=>events.push(e.code)
   await once(ws,'open')
   const start=Date.now()
   child.kill('SIGTERM')
   const outcome=await Promise.race([exited,sleep(61000,'timeout',{ref:false})])
   console.log(condition,JSON.stringify({outcome,elapsed:Date.now()-start,events}))
  }finally{
   if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL')
   await exited
   await suite.close()
  }
 }
}
async function run(){
 const {readConfig}=await import(src+'config.ts')
 const {createAppPool}=await import(src+'app.ts')
 const config=readConfig(env)
 const url=new URL(config.DATABASE_URL)
 assert.equal(url.hostname,'127.0.0.1')
 assert.equal(new URL(config.REDIS_URL).hostname,'127.0.0.1')
 url.pathname='/postgres'
 const admin=createAppPool(url.href)
 if(process.argv[2]==='cleanup'){
  try{
   const c=await admin.connect()
   try{
    await c.query('SET statement_timeout = 120000')
    await c.query({text:'DROP DATABASE IF EXISTS yaarian_j3es_test',query_timeout:125000})
    log('remaining',(await c.query("SELECT 1 FROM pg_database WHERE datname='yaarian_j3es_test'")).rowCount)
   }finally{c.release()}
  }finally{await admin.end()}
  return
 }
 function check(name,cmd,args,extra={},cwd='.',timeout=110000){
  const p=spawnSync(cmd,args,{env:{...env,...extra},cwd,encoding:'utf8',timeout,killSignal:'SIGKILL',maxBuffer:8000000})
  writeFileSync(dir+name+'.log',p.stdout+p.stderr)
  log(name,p.status,p.signal,p.error?.code)
 }
 function test(name,files,pattern,fault){
  check(name,'../../node_modules/.bin/vitest',['run','--no-fsModuleCache','--no-cache','--maxWorkers=1','--no-file-parallelism','--reporter=verbose','--config','../../../../data/j3e-s/config.mjs',...files.split(' '),...(pattern?['-t',pattern]:[])],fault?{FAULT:fault}:{},'services/backend',180000)
 }
 try{
  await admin.query('CREATE DATABASE yaarian_j3es_test')
  try{
   const node=['--import','tsx']
   check('stop',process.execPath,[...node,dir+'stop.mts','healthy','slow'],{},'.',135000)
   check('base',process.execPath,[...node,'--import',dir+'base.mjs',dir+'stop.mts','healthy'])
   check('original',process.execPath,[...node,dir+'run.mjs'],{J3ES_MODE:'orders'})
   check('signal',process.execPath,[...node,dir+'run.mjs'],{J3ES_MODE:'signals'},'.',190000)
   const stop='src/stop-shutdown.test.ts'
   test('green',stop+' src/events-stop.test.ts src/delivery.test.ts')
   for(const [name,pattern] of Object.entries({late:'480:',none:'480:',mark:'J3e-3',cut:'481/',blocking:'463:',noawait:'463:',nohook:'481/',stall:'480:',delay:'463:',second:'463:',double:'480:'}))test(name,stop,pattern,name)
   test('timer','src/upgrade.test.ts','permitted','timer')
   test('override','src/upgrade.test.ts','permitted','override')
   test('upgrade','src/upgrade.test.ts')
   test('locks','src/lock-sites')
  }finally{
   await sleep(1500)
   await admin.query('DROP DATABASE yaarian_j3es_test')
   log('remaining', (await admin.query("SELECT 1 FROM pg_database WHERE datname='yaarian_j3es_test'")).rowCount)
  }
 }finally{await admin.end()}
}
