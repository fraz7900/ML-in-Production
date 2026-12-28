import {buildApp} from "../../projects/yaarian/services/backend/src/app.ts"
import {readConfig} from "../../projects/yaarian/services/backend/src/config.ts"
import {request,Agent} from "node:http"
import {once} from "node:events"
import {setTimeout as delay} from "node:timers/promises"
import assert from "node:assert/strict"
const lines=[]
const config=readConfig({...process.env, MIN_CLIENT_VERSION:"1.0.0",CONSENT_V3_ENABLED:"true",LIVEKIT_WEBHOOK_ENABLED:"false"})
const url=new URL(config.DATABASE_URL)
url.pathname="/yaarian_t056x1a_test"
config.DATABASE_URL=url.href
const app=buildApp({config,log:l=>lines.push(l)})
await app.listen({host:"127.0.0.1",port:0})
const base={host:"127.0.0.1",port:app.server.address().port}
const body='{"bio":"body_marker𐐀"}'
const full=body+" ".repeat(16385-Buffer.byteLength(body))
async function run(chunked,mode){
 const agent=new Agent({keepAlive:true,maxSockets:1})
 const headers={"content-type":"application/json","client-version":"1.0.0",...(chunked?{"transfer-encoding":"chunked"}:{"content-length":16385})}
 const req=request({...base,agent,method:"PUT",path:"/v1/me/profile",headers})
 req.on("error",e=>console.log("request",e.code))
 const response=once(req,"response")
 if(mode==="complete")req.end(full)
 else if(chunked)req.write(full)
 else req.flushHeaders()
 const [res]=await response
 const socket=req.socket
 const start=performance.now()
 const closed=once(socket,"close").then(()=>Math.round(performance.now()-start))
 let text=""
 for await(const data of res)text+=data
 console.log({chunked,mode,status:res.statusCode,text,connection:res.headers.connection,keep:res.headers["keep-alive"],finished:req.writableFinished})
 assert.equal(res.statusCode,413)
 assert.equal(text,'{"error":"bad_request"}')
 if(mode==="idle"){
    console.log({chunked,closeMs:await closed})
 }else{
    if(mode==="late")req.end(chunked?undefined:full)
    await delay(60)
    const next=request({...base,agent,path:"/health"})
    const reply=once(next,"response")
    next.end()
    const [health]=await reply
    health.resume()
    await once(health,"end")
    console.log({chunked,mode,reused:socket===next.socket,health:health.statusCode})
 }
 agent.destroy()
}
try{
 for(const mode of ["complete","late"])for(const chunked of [false,true])await run(chunked,mode)
 await Promise.all([run(false,"idle"),run(true,"idle")])
 console.log(lines)
 assert(!lines.join("").includes("body_marker"))
}finally{await app.close()}
