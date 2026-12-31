// flock -w 7000 /tmp/yaarian-tests-b.lock node data/h3b-review3/checks.mjs
import assert from "node:assert/strict";
import {part,run} from "./source.mjs";
import {findMarks} from "../../projects/yaarian/scripts/server-logs-search.ts";
const frame=(op,text="")=>{
  const body=Buffer.from(text);
  assert(body.length<126);
  return Buffer.concat([Buffer.from([op,body.length]),body]);
};
const event=id=>JSON.stringify({type:"friend.request.received",request:{id}});
const id="request-712", right=event(id), ping=frame(0x89);
const match=frame(0x81,right), unrelated=frame(0x81,event("older"));
const pieces=[frame(1,right.slice(0,16)),ping,frame(0x80,right.slice(16))];
for (const [label,before,during,postId,expected] of [
  ["in flight",[unrelated],pieces,id,true],
  ["pre POST",[match],[],id,false],
  ["old matching event plus new unrelated event",[match],[unrelated],id,false],
  ["old matching event plus incomplete replacement",[match],[match.subarray(0,-1)],id,false],
  ["ping only",[],[ping],id,false],
  ["empty IDs",[],[frame(0x81,event(""))],"",false],
  ["null IDs",[],[frame(0x81,event(null))],null,false],
  ["numeric IDs",[],[frame(0x81,event(12))],12,false],
  ["complete during POST",[pieces[0]],pieces.slice(1),id,true]
]) {
  for (const version of ["old","head"]) {
    const chunks=[...before];
    const socket={destroyed:false,readableEnded:false,destroy(){this.destroyed=true;}};
    const code=part("function messages(", "// The headers of an answer",version)
      +part('await check("the event channel','\n}\n\nconst marks',version);
    const result=await run(label+" "+version,code,{
      pair:[{key:"a"},{key:"b",id:"b"}], PROTOCOL:"v1",
      events:async()=>({socket,protocol:"v1",frames:()=>chunks}),
      json:async()=>{chunks.push(...during);return {status:201,body:JSON.stringify({id:postId})};}
    });
    if(version==="head")assert.deepEqual(result,[expected]);
    assert(socket.destroyed);
  }
}
const welcome='{"msg":"serving initial configuration"}\n';
const row=error=>JSON.stringify({msg:"tls-alpn challenge",error})+"\n";
const rows=(a,b)=>row("no active ACME challenge: identifier: -").repeat(a)+row("opening distributed challenge token file -").repeat(b);
for(const [a,b,expected] of [[4,1,true],[3,1,false],[4,0,false],[0,0,false],[5,0,false]]) {
  let log=0;
  const result=await run("logs "+a+"+"+b,part("const logs:", "type Reply")+part("async function doorLogs","async function tryDoor")
    +"await keepLog(); await doorLogs();",{
    doorSet:async()=>({out:"door"+(++log),code:0}),
    exec:async()=>({out:welcome+(log===2?rows(a,b):""),code:0}),
    secrets:[],marks:[],findMarks
  });
  assert.deepEqual(result,[true,expected]);
}
for (const [label,failures,expected,n] of [
  ["first try",0,true,1],["one retry",1,true,2],["two retries",2,true,3],["persistent",3,false,3],
  ["nonempty",1,false,1],["other path",0,false,1],["header mismatch",1,false,2],["different status",1,false,1]
]) {
  let reports=0,other=0;
  const code=part("const empty =", "async function startDoor")+part("const same =", "async function withServer")
    +part('await check("the server\'s answers','let pair: Person');
  const result=await run(label,code,{serverPort:12345,send:async(path,more)=>{
    const reply={body:"",headers:{},status:path==="/healthz"?200:path==="/v1/catalog"?
      (Array.isArray(more.headers["Client-Version"])?403:200):path==="/v1/friendships"?401:path==="/v1/nothing"?404:413};
    if(!more.plain && path==="/v1/reports") {
      if (++reports<=failures) {
        reply.status=label==="different status"?503:502;
        if(label==="nonempty") reply.body="error";
      } else if(label==="header mismatch")reply.headers.test="unexpected";
    }
    if(!more.plain && path==="/healthz" && ++other && label==="other path")reply.status=502;
    return reply;
  }});
  assert.deepEqual(result,[expected]);
  assert.equal(reports,n);
  assert.equal(other,1);
}
