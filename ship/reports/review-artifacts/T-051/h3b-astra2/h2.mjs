// Run from repository root under lock B. Local HTTP/2 only. The peer has NO 12 KiB header limit.
// Use cleartext on loopback to isolate transport errors from certificate verification.
// Drop the listener between requests, then compare with the same peer kept up.
import { createServer, connect } from "node:http2";
import { once } from "node:events";
import assert from "node:assert/strict";
import { part } from "./checks.mjs";
const code = part("const send2 =", "// Writes ") +
  part('await check("request headers over HTTP/2','await check("a body over');
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
for(const drop of [false,true]){
  const seen = [];
  const peer = createServer();
  peer.on("stream",(stream,headers)=>{
    seen.push({url:headers[":path"]});
    console.log("received",headers[":path"],headers["x-own"].length);
    stream.respond({":status":200});
    stream.end("ok");
    if(drop)peer.close();
  });
  peer.listen(0,"127.0.0.1");
  await once(peer,"listening");
  const HOST = "127.0.0.1:"+peer.address().port;
  const errors = [];
  function http2Connect(){
    const session = connect("http://"+HOST);
    session.on("error",e=>errors.push(e.code));
    return session;
  }
  let result;
  async function check(name,fn){
    const [ok,detail] = await fn();
    console.log(drop?"peer stopped":"peer up",ok?"ok":"FAIL",name,detail,errors);
    result = ok;
  }
  try {
    await new AsyncFunction("HOST","http2Connect","seen","check",code)(HOST,http2Connect,seen,check);
    assert.deepEqual(seen.map(r=>r.url),drop?["/v1/c"]:["/v1/c","/v1/d"]);
    if(drop)assert.ok(errors.includes("ECONNREFUSED"));
    assert.equal(result,false,"a peer with no such size limit must not pass");
  } finally {
    if(peer.listening)peer.close();
  }
}
