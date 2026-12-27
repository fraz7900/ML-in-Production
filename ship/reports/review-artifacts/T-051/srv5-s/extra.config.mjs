import {readFileSync} from "node:fs"
import {resolve} from "node:path"
import {fileURLToPath} from "node:url"
const base=process.env.SRV5_BASE==="1"
const f=process.env.SRV5_FAULT
const src=resolve('services/backend/src')+'/'
const mark='console.log("REACHED '+f+'");'
function transform(code,id) {
  const file=id.slice(src.length)
  if(!id.startsWith(src)||!["j5a-together.test.ts","app.ts"].includes(file)) return
  if(base && file==="j5a-together.test.ts") code=readFileSync(fileURLToPath(new URL("./base.ts",import.meta.url)),"utf8")
  function change(a,b){
    if(code.split(a).length!==2)throw Error("expected one "+a)
    code=code.replace(a,()=>b)
  }
  if(file==="app.ts"){
    if(f==="repeat"){
      change("\n  return app;\n}",[
        "  const firstClose=app.close.bind(app); let count=0;",
        "  app.close=async()=>{ if(++count===2){"+mark+" throw Error('second close failed')} await firstClose() };",
        "  return app;","}"].join("\n"))
    }
    if(f==="leased"){
      change("await migrate(maintenancePool);",[
        "const lease=await maintenancePool.connect();",mark,
        "try { await new Promise<void>(r=>{globalThis.resume=r}) } finally { lease.release() }",
        "return;"].join("\n"))
    }
    if(["hang","normal"].includes(f)){
      change("const readyPool = createReadyPool(config.DATABASE_URL);",
        "const readyPool = createReadyPool(config.DATABASE_URL); globalThis.refs??={readyPool,redis,distinctPools};")
    }
  }else{
    change("import { Redis }", 'import {afterAll} from "vitest"; import { Redis }')
    if(f==="repeat" && base) {
      code=code.replaceAll('const suite = await isolatedDatabase();','const suite = await isolatedDatabase(); (globalThis.keep??=[]).push(suite);')
      code+='\nafterAll(async()=>{ for(const s of globalThis.keep??[]) if(!s.pool.ending) await s.close() });'
    }
    if(f==="leased"){
      change("onTestFinished(() => suite.close());","globalThis.suite=suite; onTestFinished(() => globalThis.finished=suite.close());")
      code+=String.raw`
it("observe pending suite",async()=>{
 const pool=globalThis.suite.pool
 console.log("PENDING",pool.ending,pool.ended,pool.totalCount,vi.isFakeTimers(),vi.isMockFunction(Redis.prototype.ping))
 globalThis.resume()
 await globalThis.finished
 console.log("RELEASED",pool.ended)
})
`
    }
    if(f==="hang" || f==="normal"){
      change('await job.close(); told("small cleaning");','await job.close(); '+mark+(f==="hang"?' await new Promise(()=>{});':' told("small cleaning");'))
      code+=String.raw`
it("observe hung close",async()=>{
 await pause(100)
 const {readyPool,redis,distinctPools}=globalThis.refs
 const pools=[readyPool,...distinctPools]
 const status=redis.status
 const open=status==="ready" && await redis.ping()==="PONG"
 console.log("CONNECTION",JSON.stringify({status,open,ended:pools.map(p=>!!p.ended),connected:pools.map(p=>p.totalCount)}))
 redis.disconnect()
 for(const p of pools) if(!p.ending) await p.end()
 expect(open).toBe(false)
})
`
    }
  }
  return {code,map:null}
}
export default {plugins:[{name:"srv5-lifecycle",enforce:"pre",transform}],test:{include:["services/backend/src/j5a-together.test.ts"],maxWorkers:1,fileParallelism:false,fsModuleCache:false,testTimeout:15000,hookTimeout:15000}}

