// Based on h3b-astra3/h2.mjs. Run at the repository root under slot b.
import assert from "node:assert/strict";
import {createServer, connect} from "node:http2";
import {once} from "node:events";
import {execFileSync} from "node:child_process";
import {stripTypeScriptTypes} from "node:module";
const revisions=["61ede16aa","bbbeae36c","c4051ccd3"];
const HOST="127.0.0.1:27169";
const scripts=revisions.map(rev=>{
  const src=execFileSync("git",["show",rev+":projects/yaarian/scripts/try-front-door.ts"],{encoding:"utf8"});
  function part(start,stop){
    const a=src.indexOf(start), b=src.indexOf(stop,a);
    assert(a>=0 && b>a);
    return stripTypeScriptTypes(src.slice(a,b));
  }
  const send=part("const send2 =", "// Writes ")+"return send2;";
  const forbidden=part("const empty =", "async function startDoor")+part('await check("every forbidden','await check("the stand-in saw');
  const limit=part('await check("request headers over HTTP/2','await check("a body over');
  return {send,forbidden,limit};
});
const AsyncFunction=Object.getPrototypeOf(async()=>{}).constructor;
const failures=[];
for(const [mode,expected] of [
  ["normal","111"],["code 90","110"],["code 91","110"],
  ["interrupted 200","010"],["interrupted 404","010"],["half then close","111"],
  ["half then GOAWAY 2","010"],
  ["end queued 200 then GOAWAY 2","010"],["end queued 404 then GOAWAY 2","010"],
  ["END_STREAM 404 then GOAWAY 2","observe"],["flushed 200 then GOAWAY 2","observe"],
  ["after client end","111"],
  ["complete 200 then GOAWAY 0","111"],["complete 200 then delayed GOAWAY 2","111"],
  ["both through","000"],["no listener","100"],["end queued over then GOAWAY 9","101"],
  ["END_STREAM over then GOAWAY 9","observe"],
  ["interrupted over with GOAWAY 9","101"]
]){
 for(const [i,{send,forbidden,limit}] of scripts.entries()){
  const seen=[],events=[],results=[];
  const denied=mode.includes("404");
  const peer=createServer();
  peer.on("sessionError",()=>{});
  peer.on("stream",(s,h)=>{
    const url=h[":path"], session=s.session;
    s.on("error",()=>{});
    if(!denied)assert.equal(h["x-own"].length,url==="/v1/c"?11000:14000);
    if(url==="/v1/d" && mode!=="both through"){
      if(mode.startsWith("END_STREAM over")){
        s.respond({":status":431},{endStream:true}); session.goaway(9);
      } else if(mode.startsWith("end queued over")){
        s.respond({":status":431}); s.end("whole"); session.goaway(9);
      } else if(mode.startsWith("interrupted over")){
        s.respond({":status":431}); setTimeout(()=>session.goaway(9),40);
      } else session.goaway(mode.startsWith("code")?Number(mode.slice(5)):9);
      return;
    }
    if(!denied)seen.push({url});
    if(mode==="no listener")peer.close();
    if(mode.startsWith("END_STREAM 404") && url==="/readyz"){
      s.respond({":status":404},{endStream:true}); session.goaway(2);
      return;
    }
    s.respond({":status":denied?404:200});
    if(url==="/v1/c"||url==="/readyz"){
      if(mode==="interrupted 200"||mode==="interrupted 404"){
        setTimeout(()=>session.goaway(2),40);
        return;
      }
      if(mode.startsWith("half then")){
        s.write("half"); setTimeout(()=>mode.endsWith("close")?s.close(2):session.goaway(2),40);
        return;
      }
      if(mode.startsWith("flushed")){
        s.end("whole",()=>{if(!session.destroyed)session.goaway(2);});
        return;
      }
      if(mode.startsWith("complete ") || mode.startsWith("end queued 200") || mode.startsWith("end queued 404")){
        s.end(denied?"":"whole");
        if(mode.includes("delayed"))setTimeout(()=>events.push("delayed: peer destroyed="+session.destroyed),40);
        if(mode.includes("delayed"))setTimeout(()=>{if(!session.destroyed)session.goaway(2);},45);
        else session.goaway(Number(mode.at(-1)));
        return;
      }
    }
    s.end(denied?"":"whole");
  });
  peer.listen(27169,"127.0.0.1");
  await once(peer,"listening");
  const connectLocal=()=>{
    const c=connect("http://"+HOST);
    c.on("goaway",n=>events.push("G"+n));
    c.on("error",e=>events.push(e.code));
    const request=c.request.bind(c);
    c.request=h=>{
      const s=request(h), url=h[":path"];
      s.on("response",(h,flags)=>events.push(url+" "+h[":status"]+(flags&1?" END_STREAM":"")));
      s.on("data",chunk=>events.push(url+" data "+chunk.length));
      s.on("end",()=>events.push(url+" end"));
      // Synthetic events after the actual end listener has resolved the reply.
      if(url==="/v1/c" && mode==="after client end")s.on("end",()=>queueMicrotask(()=>{
        c.emit("goaway",2);
        c.emit("error",Object.assign(new Error("test"),{code:"LATE_TEST_ERROR"}));
      }));
      s.on("error",e=>events.push(url+" "+e.code));
      return s;
    };
    return c;
  };
  const ask=new Function("HOST","http2Connect",send)(HOST,connectLocal);
  const send2=async(...args)=>{
    const r=await ask(...args);
    results.push([r.status,r.body,r.open,r.fault]);
    return r;
  };
  let ok;
  try{
    await new AsyncFunction("send2","seen","forbidden","check",denied?forbidden:limit)(
      send2,seen,()=>[],async(_,fn)=>{[ok]=await fn();});
    console.log(mode,revisions[i],ok?"ok":"FAIL",JSON.stringify(results),events.join(" "));
    if(expected!=="observe" && ok!==Boolean(Number(expected[i])))failures.push([mode,revisions[i],ok]);
    if(mode==="after client end")assert(events.includes("LATE_TEST_ERROR"));
    if(mode.includes("over then") || mode.startsWith("interrupted over"))assert.equal(results[0][0],200);
    if(mode==="half then close")assert(events.includes("/v1/c end"));
    if(mode.startsWith("interrupted ") || mode==="half then GOAWAY 2")assert(events.some(s=>s.endsWith(" ERR_HTTP2_SESSION_ERROR")));
    if(i===2 && mode==="normal")assert.deepEqual([results[1][0],results[1][2],results[1][3].split(", ").includes("goaway 9")],[0,true,true]);
  }finally{
    if(peer.listening)await new Promise(resolve=>peer.close(resolve));
  }
 }
}
assert.deepEqual(failures,[]);
