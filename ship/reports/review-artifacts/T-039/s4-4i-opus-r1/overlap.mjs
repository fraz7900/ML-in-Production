import {fixture,yes,no,check} from "./units.mjs";
// A competing mapping is made during the preceding wait. The add is refused.
{
 const r=fixture(),ports=r.ports.DOUBLE_A;
 r.on=s=>{if(s.endsWith("--no-rebind tcp:3000 tcp:41000"))ports.set("tcp:8081","tcp:8081")};
 const err=await r.map.run();const left=await r.end();
 check("1341 same target after refusal",[err,left.length,ports.get("tcp:8081")??"gone"],["could not map port 8081 on phone 1.",0,"tcp:8081"]);
}
// Simulate a first list taking 50 s and an already spawned remove delayed 30 s.
// Recovery and the new phone step run between 75 and 80. The old client
// then delivers its original command before its own 60 s timeout.
{
 const r=fixture(),late=Promise.withResolvers(),timer=globalThis.setTimeout;
 await r.map.run();let expire,hit=false;
 globalThis.setTimeout=(fn,ms,...args)=>{if(ms===75000)expire=fn;return timer(fn,ms,...args)};
 r.on=async s=>{if(!hit&&s.endsWith("--remove tcp:17881")){hit=true;expire();await late.promise}};
 const left=await r.end();globalThis.setTimeout=timer;
 const stop=await r.stop();const next=fixture(false,new URL("http://127.0.0.1:42000"),r.path);next.ports.DOUBLE_A=r.ports.DOUBLE_A;
 const err=await next.map.run();const before=next.ports.DOUBLE_A.size;
 late.resolve();await new Promise(done=>setImmediate(done));
 check("1342 delayed delivery",[hit,left.length,stop,err,before,next.ports.DOUBLE_A.size,next.note().phones[0].reversePorts.length],[true,1,0,null,4,4,4]);
}
// A crash or reboot ends all local programs and the USB session. Folder B uses the same phone.
{
 const a=fixture();await a.map.run();await a.app.run();
 a.ports.DOUBLE_A.clear();a.ops.length=0;
 a.seed({...a.state,livekitStarted:true,livekitOwner:"a".repeat(32)});
 a.d.execLiveKit=async()=>yes("Nothing of this run is running; the LiveKit that runs now is not recognised as its own and was not changed.");
 const b=fixture(false,new URL("http://127.0.0.1:42000"));b.ports.DOUBLE_A=a.ports.DOUBLE_A;
 await b.map.run();await b.app.run();
 const before=b.ports.DOUBLE_A.size;const code=await a.stop();
 console.log("1343",a.lines,a.ops.filter(s=>/force-stop|--remove/.test(s)));
 check("1343 after restart across folders",[before,code,b.ports.DOUBLE_A.size,a.ops.some(s=>s.includes("force-stop"))],[4,0,4,false]);
}
// A successful recovery cannot save any progress because the disk is full.
// Fail writes via the dependency's notePath getter after the initial read.
{
 const r=fixture();await r.map.run();await r.app.run();
 r.on=s=>{if(s==="devices")r.d.notePath=r.path+"/bad"};
 const code=await r.stop();r.d.notePath=r.path;r.on=undefined;
 console.log("1344",code,r.lines.at(-1),r.note().phones[0].appOpened);
 r.ops.length=0;r.ports.DOUBLE_A.set("tcp:8081","tcp:8081");
 const again=await r.stop();
 check("1344 retry after fixing permissions",[again,r.ops.filter(s=>/force-stop|--remove/.test(s))],[0,[]]);
}
