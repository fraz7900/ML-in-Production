// File changes are in memory for one Vitest process, never written to src.
import {resolve} from 'node:path'
const fault=process.env.SRV5_FAULT || ""
const mark='console.log("REACHED '+fault+'");'
const src=resolve('services/backend/src')+'/'
function transform(code,id) {
  if(!fault || !id.startsWith(src)) return
  const file=id.slice(src.length)
  function change(a,b){
    if(code.split(a).length!==2) throw Error("expected one match: "+a)
    code=code.replace(a,()=>b)
  }
  if(file==="lock-sites.test.ts" && fault==="swap"){
    change("const violations = s0Violations(sources);",[
      'expect(s0Violations(sources)).toEqual([]);',
      'const path="talk/routes.ts", right=sources.get(path)!;',
      'const wrong=right.replace(/(  await lockPairKeys.*\\n)(  await lockTalkKeys.*\\n)/,"$2$1");',
      'expect(wrong).not.toBe(right); sources.set(path,wrong);',mark,
      'const violations=s0Violations(sources);',
      'sources.set(path,right); expect(s0Violations(sources)).toEqual([]);'
    ].join("\n"))
  }else if(file==="app.ts"){
    const guard="if (closing) return;\n      timer = setInterval"
    const ping="await redis.ping().catch("
    const jobs="const closedJobs = await Promise.allSettled([smallClean?.close(), eraseLoop?.close()]);"
    if(fault==="591"){
      change(guard,"timer = setInterval")
      change(ping,mark+" if (closing) return; "+ping)
    }
    if(fault==="602"){
      change(guard,mark+" timer = setInterval")
      change("if (!closeRequested) {","{")
    }
    if(fault==="601") change('if (job.status === "rejected") throw job.reason;', 'if(job.status==="rejected"){'+mark+'}')
    if(fault==="601-seq") change(jobs,mark+" await smallClean?.close(); await eraseLoop?.close(); const closedJobs=[];")
    if(fault==="601-all") change(jobs,mark+" await Promise.all([smallClean?.close(),eraseLoop?.close()]); const closedJobs=[];")
    if(fault==="610") change("clearInterval(noticeTimer);",mark)
    if(fault==="661") change("await readyPool.end();",mark)
    if(fault==="662") change("noticeTimer.unref();","noticeTimer.unref(); "+mark+' throw Error("startup after held ping");')
    if(fault==="660") change("const config = options.config ?? readConfig();",mark+' throw Error("synchronous build error");')
    if(fault==="655-start") change("await migrate(maintenancePool);",mark+" await new Promise(()=>{});")
    if(fault==="655-close" || fault==="655-combined"){
      change(jobs,mark+" const closedJobs=await Promise.allSettled([smallClean?.close().then(()=>{},()=>{}).then(()=>new Promise(()=>{})),eraseLoop?.close()]);")
      change("const errorCodes = new WeakMap", "globalThis.resources={redis,ready:()=>readyPool,distinctPools}; const errorCodes = new WeakMap")
    }
    if(fault==="late-job") change("eraseLoop?.start();","eraseLoop?.start(); "+mark+' throw Error("failure after jobs started");')
    if(fault==="wrong-job") change(jobs,mark+' const closedJobs = await Promise.allSettled([smallClean?.close()]);')
  }else if(file==="j5a-together.test.ts"){
    if(["660","655-close","655-combined","655-start","proxy-error","late-job","second-close"].includes(fault)){
      change("onTestFinished(() => suite.close());","(globalThis.suites??=[]).push(suite); onTestFinished(() => suite.close());")
      change("proxy.listen(0,", "(globalThis.proxies??=[]).push(proxy); proxy.listen(0,")
      code+=String.raw`
it("observer after teardown",async ()=>{
  await pause(75)
  const state={
    pool:(globalThis.suites??[]).map(s=>s.pool.ended),
    listening:(globalThis.proxies??[]).map(p=>p.listening),
    fake:vi.isFakeTimers(), spies:[Redis.prototype.ping,globalThis.setInterval,smallClean.startSmallClean,erasing.createEraseLoop].map(x=>vi.isMockFunction(x))
  }
  console.log("STATE "+JSON.stringify(state))
  const r=globalThis.resources
  if(r){
    console.log("APP "+JSON.stringify({redis:r.redis.status,readyPoolEnded:!!r.ready().ended,appPoolsEnded:r.distinctPools.map(p=>!!p.ended)}))
    r.redis.disconnect()
    for(const pool of [r.ready(),...r.distinctPools]) if(!pool.ending) await pool.end()
  }
  expect(state.pool.length).toBeGreaterThan(0)
  expect(state.pool.every(Boolean)).toBe(true)
  expect(state.listening.some(Boolean)||state.fake||state.spies.some(Boolean)).toBe(false)
})
`
    }
    if(fault==="655-combined") change('await app.ready();\n    // The readiness','await app.ready(); throw Error("original after ready");\n    // The readiness')
    if(fault==="proxy-error") change('await once(proxy, "close");','await once(proxy, "close"); '+mark+' throw Error("proxy cleanup error");')
    if(fault==="second-close") change('const app = buildApp(options);','const app = buildApp(options); const close=app.close.bind(app); let calls=0; app.close=async()=>{ if(++calls===2){'+mark+' throw Error("second close error");} return await close(); };')
  }else return
  return {code,map:null}
}
export default {
  plugins:[{name:"srv5-test-only",enforce:"pre",transform}],
  test:{include:["services/backend/src/{lock-sites*,j5a-together,app}.test.ts"],maxWorkers:1,fileParallelism:false,fsModuleCache:false,testTimeout:15000,hookTimeout:15000}
}

