import {connect,createServer} from "node:net"
import {setTimeout as sleep} from "node:timers/promises"
import {once} from "node:events"
import {buffer} from "node:stream/consumers"
import {randomBytes} from "node:crypto"
import assert from "node:assert/strict"
import {startDelay,fromRoundTrip} from "../projects/yaarian/scripts/phone-test-delay.ts"
const host="127.0.0.1", now=()=>performance.now(), range=a=>[Math.min(...a),Math.max(...a)].map(x=>x.toFixed(2))
async function pair(rtt,rate=null,handshakeDelay=false,extra={}){
 const server=createServer({allowHalfOpen:true})
 await once(server.listen(0,host),"listening")
 const slow=await startDelay({ports:[{listenPort:0,targetPort:server.address().port}],...fromRoundTrip(rtt),bytesPerSecondPerDirection:rate,handshakeDelay,...extra})
 const accepted=once(server,"connection")
 const start=now()
 const a=connect({host,port:slow.ports[0],allowHalfOpen:true})
 const [b]=await accepted
 for(const s of [a,b])s.setNoDelay(true).on("error",()=>{})
 return {a,b,start,slow,async close(){a.destroy();b.destroy();await slow.close();server.close()}}
}
async function send(a,b,n){
 const data=randomBytes(n), chunks=[]
 let seen=0
 const start=now()
 const elapsed=await new Promise(resolve=>{
  function read(chunk){
   chunks.push(chunk);seen+=chunk.length
   if(seen>=n){b.off("data",read);resolve(now()-start)}
  }
  b.on("data",read)
  a.write(data)
 })
 assert.ok(Buffer.concat(chunks).equals(data))
 return elapsed
}

const p=await pair(1000,16000,true)
const {a,b,slow}=p
const start=now()
const transfer=send(a,b,800)
await sleep(100)
const t=now()
slow.hold(5)
const down=send(b,a,800)
console.log("hold started",t-start,"post hold, download ideal 550",await down-5000,"upload ideal 1550",await transfer-(t-start)-5000)
await p.close()
const ports=[{listenPort:0,targetPort:9},{listenPort:0,targetPort:9}]
const pending=startDelay({ports})
ports[1].listenPort=-1
try {
 const second=await pending
 await second.close()
 console.log("startup used initial settings")
} catch (err) { console.log("second pair changed during setup",err.code) }
for(const field of ["listenHost","targetHost"]){
 for(const value of ["localhost","::1","127.0.0.1 ","",null,"loopback.invalid"]){
  await assert.rejects(startDelay({ports:[ports[0]],[field]:value}),/127\.0\.0\.1/)
 }
}
console.log("12 host validation checks passed")
