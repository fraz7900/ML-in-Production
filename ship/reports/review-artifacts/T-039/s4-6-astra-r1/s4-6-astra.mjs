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
const mode=process.argv[2]??"all"
if(mode==="all"||mode==="plain"){
 for(const rtt of [0,100,300,1000]){
  const p=await pair(rtt,null,true),{a,b}=p
  b.on("data",d=>b.write(d))
  const times=[]
  for(let i=0;i<4;i++)times.push(await send(a,a,100))
  console.log("exchange RTT",rtt,"fresh/kept",times.map(x=>x.toFixed(2)))
  await p.close()
  const q=await pair(rtt)
  for(const [from,to] of [[q.a,q.b],[q.b,q.a]]){
   const times=[],sent=[]
   to.on("data",chunk=>{for(const byte of chunk){assert.equal(byte,times.length);times.push(now()-sent[times.length])}})
   for(let i=0;i<150;i++){sent.push(now());from.write(Buffer.from([i]));await sleep(2)}
   while(times.length<sent.length)await sleep(5)
   console.log("150 pieces",rtt/2,range(times))
  }
  await q.close()
 }
}
if(mode==="all"||mode==="bulk"){
 for(const size of [500000,5000000]){
  const times=[]
  for(let i=0;i<3;i++){
   const p=await pair(300)
   times.push(await send(p.a,p.b,size));await p.close()
  }
  console.log("bulk one-way 150",size,times.map(x=>x.toFixed(2)))
 }
}
if(mode==="all"||mode==="rate"){
 for(const [rtt,rate,n] of [[300,16000,8000],[0,16000,800],[0,2,1]]){
  for(const hold of [false,true]){
   const times=[]
   for(let i=0;i<3;i++){
    const p=await pair(rtt,rate)
    const t=send(p.b,p.a,n)
    const pause=rate===2?250:20
    if(hold){await sleep(rtt/2+10);p.slow.hold(pause/1000)}
    times.push(await t);await p.close()
   }
   console.log("downlink rtt rate n hold",rtt,rate,n,hold,times.map(x=>x.toFixed(2)))
  }
 }
}
if(mode==="all"||mode==="close"){
 for(let i=0;i<12;i++){
  const p=await pair(8,null,false,{maxBufferedBytes:32768})
  const left=randomBytes(1200000+i),right=randomBytes(1400000-i)
  p.slow.hold(.02)
  p.a.end(left);p.b.end(right)
  await sleep(30)
  const [a,b]=await Promise.all([buffer(p.a),buffer(p.b)])
  assert.ok(a.equals(right)&&b.equals(left))
  await p.close()
 }
 for(let i=0;i<20;i++){
  const p=await pair(1000,16000,true)
  p.slow.hold(5)
  p.a.write(Buffer.alloc(200000));p.b.write(Buffer.alloc(200000))
  await sleep(2);await p.slow.close();await p.close()
 }
 await sleep(50)
 console.log("finished duplex and close",process.getActiveResourcesInfo())
}
