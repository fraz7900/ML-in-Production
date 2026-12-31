// From repository root under B lock. Only local, transient Caddy containers.
// Adapt before starting. Require a single internal issuer for every host-network test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync, spawnSync, spawn } from "node:child_process";
import { createServer } from "node:http";
import { connect } from "node:tls";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";

const image = "caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0";
const source = readFileSync("projects/yaarian/infra/server/front-door/Caddyfile","utf8");
const DOMAIN = "door.test", CALLER = "127.0.0.9";
const local = "127.0.0.1";
const docker = (...args) => execFileSync("docker",args,{encoding:"utf8",stdio:"pipe",timeout:30000}).trim();
function input(args,text){
  const result = spawnSync("docker",args,{encoding:"utf8",input:text,timeout:30000});
  assert.equal(result.status,0,"Docker "+args[0]+" failed: "+result.error?.message+" "+result.stderr?.slice(-150));
  return result.stdout;
}
let nextPort = 27170;
async function listen(server){
  server.listen(nextPort++,local);
  await once(server,"listening");
  return server.address().port;
}
async function free(){
  const s = createServer();
  const port = await listen(s);
  await new Promise(resolve=>s.close(resolve));
  return port;
}
async function door(file,backend,exercise,isolated=false){
  const name = "yaarian-door-rev3-a-"+randomBytes(5).toString("hex");
  const port = await free(), plain = await free();
  const domain = isolated ? "api.example.invalid" : DOMAIN;
  const base = ["run","--pull","never","--rm","-i","--name",name,"--read-only","--memory","256m","--cap-drop","ALL",
    "--cap-add","NET_BIND_SERVICE","--security-opt","no-new-privileges:true","--tmpfs","/data","--tmpfs","/config",
    "--env","DOOR_BIND="+local,"--env","DOOR_HTTP_PORT="+plain,"--env","DOOR_HTTPS_PORT="+port,
    "--env","DOOR_DOMAIN="+domain,"--env","DOOR_SERVER_PORT="+backend,"--env","DOOR_TLS="+(isolated?"":"tls internal")];
  const config = input([...base,"--network","none",image,"caddy","adapt","--adapter","caddyfile","--config","-"],file);
  if(!isolated){
    const policies = JSON.parse(config).apps.tls.automation.policies;
    assert.deepEqual(policies.flatMap(p=>p.subjects??[]),[DOMAIN]);
    assert.deepEqual(policies.flatMap(p=>p.issuers?.map(i=>i.module)??[]),["internal"]);
  } else assert.ok(config.includes("http://127.0.0.1:9/directory"));
  console.log("starting",name);
  const child = spawn("docker",[...base,"--network",isolated?"none":"host",image,"caddy","run","--config","-"]);
  child.stdout.resume();
  child.stderr.resume();
  child.stdin.on("error",()=>{});
  child.stdin.end(config);
  const closed = once(child,"close");
  const id = name;
  function read(){
    const r = spawnSync("docker",["logs",id],{encoding:"utf8",timeout:10000});
    assert.equal(r.status,0);
    const text = r.stdout+r.stderr;
    assert.ok(text.includes("serving initial configuration"));
    return text;
  }
  try{
    let ca;
    for(let i=0;i<30;i++){
      await sleep(300);
      if(isolated)break;
      try{ca=docker("exec",id,"cat","/data/caddy/pki/authorities/local/root.crt");}catch{}
      if(ca){
        const probe=connect({host:local,port,localAddress:CALLER,servername:DOMAIN,ca});
        try {
          await once(probe,"secureConnect");
          break;
        } catch {ca=undefined;}
        finally {probe.destroy();}
      }
    }
    if(!isolated)assert.ok(ca);
    await exercise({port,plain,ca,read});
  } finally {
    if(child.exitCode===null)docker("stop",id);
    await closed;
    assert.equal(docker("ps","-a","-q","--filter","name="+name),"");
    console.log("removed",name);
  }
}

// Use the existing try-out's ClientHello fixture. One handshake per observation.
import {part} from "./source.mjs";
import {connect as tcpConnect} from "node:net";
const hello = new Function("randomBytes", part("function hello(", "// Plain HTTP on the HTTPS port") + "return hello;")(randomBytes);
const samples=["tagname.test","TAGNAME.TEST","identifier: tagname","challenge token file tagname",
  "a\n"+CALLER,"a\r\n"+CALLER,
  ...["\n","\r","\r\n","\t","\u0000","\u0001","\u000b","\u000c","\u001b","\u001f","\u007f"].map(c=>"a"+c+"tagname.test")];
const backend=await free();
await door(source,backend,async({port,read})=>{
  function rows(){
    return read().split("\n").filter(row=>row.includes('"msg":"tls-alpn challenge"')).map(row=>JSON.parse(row));
  }
  let count=0;
  const types=new Map();
  async function observe(name){
    const socket=tcpConnect({host:local,port,localAddress:CALLER});
    socket.setTimeout(3000,()=>socket.destroy());
    socket.on("data",()=>socket.destroy());
    socket.on("connect",()=>socket.write(hello(name)));
    await once(socket,"close");
    let got=rows();
    for(let i=0;got.length<=count && i<10;i++){await sleep(60);got=rows();}
    assert.equal(got.length,++count);
    const row=got.at(-1);
    assert.deepEqual(Object.keys(row).sort(),["error","level","logger","msg","ts"]);
    assert(/(identifier: |challenge token file )-$/.test(row.error));
    assert(!read().toLowerCase().includes("tagname"));
    assert(!read().includes(CALLER));
    types.set(row.error,(types.get(row.error)??0)+1);
    return row.error.endsWith("challenge token file -");
  }
  for(const name of samples) await observe(name);
  const long=n=>"tagname".padEnd(n,"a");
  let low=300,high=5000;
  assert.equal(await observe(long(low)),false);
  assert.equal(await observe(long(high)),true);
  while(high-low>1){
    const middle=Math.floor((high+low)/2);
    if(await observe(long(middle)))high=middle;else low=middle;
  }
  console.log("change in text between",low,high);
  for(const n of [249,250,251,255,256,low-1,low,high,high+1,4095,4096,4097,5000]){
    console.log(n,await observe(long(n))?"file":"identifier");
  }
  console.log(count,"rows, no caller or marker",Object.fromEntries(types));
});
const issuer=source.replace("ocsp_stapling off","ocsp_stapling off\n\tacme_ca http://127.0.0.1:9/directory");
await door(issuer,backend,async({read})=>{
  await sleep(2500);
  const errors=read().split("\n").filter(row=>row.includes("connection refused")).map(row=>JSON.parse(row));
  assert(errors.some(row=>row.error?.includes("connection refused")));
  console.log("issuer failure cause readable",errors.map(row=>row.msg));
},true);
