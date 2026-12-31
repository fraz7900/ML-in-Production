// From repository root, under the B lock. No Docker. Exercise the checks at the reviewed head.
// Each case gets a new scope. Only I/O and delays are replaced.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { EventEmitter } from "node:events";
import { findMarks } from "../../projects/yaarian/scripts/server-logs-search.ts";

const source = readFileSync("projects/yaarian/scripts/try-front-door.ts", "utf8");
export function part(from, to) {
  const a = source.indexOf(from);
  const b = source.indexOf(to, a);
  assert.ok(a >= 0 && b > a, from);
  return stripTypeScriptTypes(source.slice(a,b));
}
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
async function run(label, code, args, expected) {
  const results = [];
  async function check(name, action) {
    const [ok, detail] = await action();
    results.push(ok);
    console.log(label,ok ? "ok" : "FAIL",name,detail);
  }
  const scope = {check, sleep: async () => {}, ...args};
  await new AsyncFunction(...Object.keys(scope),code)(...Object.values(scope));
  if (expected) assert.deepEqual(results,expected);
  else if (results.includes(true)) {
    console.error("Unexpected green:",label);
    process.exitCode = 1;
  }
}
const welcome = '{"msg":"serving initial configuration"}\n';
const handshake = '{"logger":"tls","msg":"tls-alpn challenge","error":"no active ACME challenge: identifier: -"}\n';
const order = '{"logger":"tls.issuance.acme","msg":"trying to solve challenge","ca":"https://issuer.invalid/acme"}\n';
const logCode = part("const logs:", "type Reply") + part("async function doorLogs", "async function tryDoor")
  + "await keepLog(); await doorLogs();";
export async function logs(label, expected, {badId=0, failure=0, noStart=0, extra="", read}={}) {
  let index = 0;
  await run(label,logCode,{
    doorSet: async () => ({code:0,out:++index===badId?"":"door-"+index}),
    exec: async () => ({code:index===failure?1:0,out:read?.[index-1] ??
      ((index===noStart?"":welcome)+(index===2?handshake+extra:""))}),
    marks:[{kind:"caller",value:"127.0.0.9"}],secrets:[],findMarks
  },expected);
  assert.equal(index,2);
}
function frame(op, text) {
  const body = Buffer.from(text);
  assert.ok(body.length<126);
  return Buffer.concat([Buffer.from([op,body.length]),body]);
}
const event = id => JSON.stringify({type:"friend.request.received",request:{id}});
const ping = frame(0x89,"");
const correct = event("new-request");
async function channel(label, chunks, expected, {before=[],id="new-request"}={}) {
  const socket = {destroyed:false,readableEnded:false,destroy(){this.destroyed=true;}};
  const data = [...before];
  const code = part("function messages(", "// The headers of an answer")
    + part('await check("the event channel','\n}\n\nconst marks');
  try {
    await run(label,code,{
      pair:[{key:"a"},{key:"b",id:"b"}], PROTOCOL:"yaarian.v1",
      events:async () => ({socket,protocol:"yaarian.v1",frames:()=>data}),
      json:async () => {
        data.push(...chunks);
        return {status:201,body:JSON.stringify({id})};
      }
    },expected);
  } finally {assert.equal(socket.destroyed,true);}
}
async function redirect(arrival) {
  const seen = [];
  await run("forwarded="+arrival,part("const empty =", "async function startDoor")
    + part('await check("port 80 redirects','\n}\n\nasync function limits'),{
    HOST:"door.test:443",httpPort:80,seen,
    send:async (path, options)=>{
      if(options.headers?.Host==="other.test")return {status:404,body:"",headers:{}};
      if(arrival)seen.push({url:path});
      return {status:308,body:"",headers:{location:"https://door.test:443"+path}};
    }
  },[!arrival]);
}
async function headers(fault,expected) {
  const seen = [];
  const code = part("const send2 =", "// Writes ")+part('await check("request headers over HTTP/2','await check("a body over');
  function http2Connect() {
    const session = new EventEmitter();
    session.destroy = () => {};
    session.request = headers => {
      const stream = new EventEmitter();
      stream.end = () => {
        const large = headers["x-own"].length===14000;
        if(large && fault==="connection refused") {
          session.emit("error",Object.assign(new Error("connection refused"),{code:"ECONNREFUSED"}));
          return;
        }
        if(large || fault!=="swapped") seen.push({url:headers[":path"]});
        if(large && fault==="swapped") stream.emit("error",new Error("response lost"));
        else {stream.emit("response",{":status":200});stream.emit("end");}
      };
      return stream;
    };
    return session;
  }
  await run(fault,code,{HOST:"door.test",seen,http2Connect},expected);
  console.log("stand-in URLs",seen.map(r=>r.url));
}
if (import.meta.main) {
  await logs("both",[true,true]);
  for(const key of ["failure","badId","noStart"])for(const n of [1,2])
    await logs(key+n,[false,false],{[key]:n});
  await logs("order on separate line",[false,true],{extra:order});
  await logs("caller on challenge line",[true,false],{extra:handshake.replace('identifier: -','127.0.0.9')});
  await channel("ping only",[ping],[false]);
  await channel("other request",[frame(0x81,event("earlier"))],[false]);
  await channel("partial",[frame(0x81,correct).subarray(0,-1)],[false]);
  await channel("fragmented",[frame(1,correct.slice(0,7)),ping,frame(0x80,correct.slice(7))],[true]);
  await redirect(false);
  await redirect(true);
  await headers("both pass",[false]);
  await headers("connection refused");
  await headers("swapped");
  await channel("pre-POST only",[],undefined,{before:[frame(0x81,correct)]});
  await channel("two null ids",[frame(0x81,event(null))],undefined,{id:null});
}
