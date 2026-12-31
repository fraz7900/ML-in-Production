// From repository root under B lock. Only local, transient Caddy containers.
// Adapt before starting. Require a single internal issuer for every host-network test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync, spawnSync, spawn } from "node:child_process";
import { createServer,request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import { connect } from "node:tls";
import { connect as connect2 } from "node:http2";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { logs,part } from "./checks.mjs";
import { findMarks } from "../../projects/yaarian/scripts/server-logs-search.ts";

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
async function listen(server){
  server.listen(0,local);
  await once(server,"listening");
  return server.address().port;
}
async function free(){
  const s = createServer();
  const port = await listen(s);
  s.close();
  return port;
}
async function door(file,backend,exercise,isolated=false){
  const name = "yaarian-door-rev2-a-"+randomBytes(5).toString("hex");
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
const marker = "reviewmark";
const offers = [["acme-tls/1"],["h2","acme-tls/1"],["acme-tls/1","http/1.1"],[marker],["h2"]];
const verify = process.argv.includes("verify");
const names = verify ? ["test\n"+CALLER,"test\r\n"+CALLER]
  : process.argv.includes("whitespace")
  ? ["test\t"+marker+".test","test\r"+marker+".test","test\n"+marker+".test","test\r\n"+marker+".test"]
  : [DOMAIN,marker+".test",marker.toUpperCase()+".test","",marker+".sub.test",marker+" space.test"];
async function handshake(port,servername,ALPNProtocols){
  await new Promise(resolve=>{
    const socket=connect({host:local,port,localAddress:CALLER,servername,ALPNProtocols,rejectUnauthorized:false},
      ()=>socket.destroy());
    socket.on("error",()=>{});
    socket.setTimeout(3000,()=>socket.destroy());
    socket.on("close",resolve);
  });
}
async function privacy({port,plain,ca,read},control,patched=false){
  const host=DOMAIN+":"+port;
  for(const name of names)for(const list of offers)await handshake(port,name,list);
  for(const secure of [false,true]){
    await new Promise((resolve,reject)=>{
      const req=(secure?httpsRequest:httpRequest)({host:local,port:secure?port:plain,servername:DOMAIN,ca,agent:false,
        localAddress:CALLER,path:"/.well-known/acme-challenge/"+marker+"?q="+marker,
        headers:{Host:host,Authorization:"Bearer "+marker,"User-Agent":marker}},res=>{
          res.resume();res.on("end",resolve);
        });
      req.on("error",reject);req.end();
    });
  }
  await sleep(350);
  const text=read();
  const challenges=text.split("\n").filter(row=>row.includes('"msg":"tls-alpn challenge"')).map(row=>JSON.parse(row));
  assert.ok(challenges.length>=2);
  const found=findMarks([{kind:"address",value:CALLER},{kind:"marker",value:marker}],[{container:"door",text}]);
  console.log("challenge rows",challenges.length,"keys",Object.keys(challenges[0]),"hits",found);
  if(verify){
    const count=challenges.filter(row=>row.error?.includes(CALLER)).length;
    console.log(patched?"candidate":"head","address in error",count,"remote address fields",
      challenges.filter(row=>row.remote_addr).length);
    assert.equal(count,patched?0:2);
    assert.equal(found.length,patched?0:1);
    await logs(patched?"candidate":"head",[true,patched],{read:[text,text]});
    return;
  }
  if(!control)console.log("fully masked identifier",challenges.filter(row=>row.error?.endsWith("identifier: -")).length);
  for(const key of ["msg","error","server_name","remote_addr"]){
    console.log("marked values in",key,challenges.filter(row=>row[key]?.toLowerCase().includes(marker)).length);
  }
  await logs(control?"without filter":"with filter",[true,!control],{read:[text,text]});
  assert.equal(found.length,control?2:0);
  if(!control){
    const h2=connect2("https://"+host,{createConnection:()=>connect({host:local,port,ca,servername:DOMAIN,
      localAddress:CALLER,ALPNProtocols:["h2"]})});
    h2.on("error",e=>console.log("session ended",e.code));
    try {
      await once(h2,"remoteSettings");
      console.log("advertised max",h2.remoteSettings.maxHeaderListSize);
      h2.on("goaway",code=>console.log("GOAWAY",code));
      const stream=h2.request({":path":"/v1/d","x-own":"a".repeat(14000)});
      stream.on("error",e=>console.log("stream ended",e.code));
      stream.resume();
      stream.end();
      await new Promise(resolve=>stream.on("close",resolve));
    } finally {h2.destroy();}
  }
}
const AsyncFunction=Object.getPrototypeOf(async function(){}).constructor;
async function retry(label,extra,wanted){
  const file=source.replace("header_up -Via","header_up -Via\n\t\t"+extra);
  assert.notEqual(file,source);
  const actual=[];
  async function check(name,fn){
    const [ok,detail]=await fn();
    console.log(label,ok?"ok":"FAIL",name,detail);
    actual.push(ok);
  }
  async function exercise(stand,checks){
    const backend=await listen(stand);
    try {
      await door(file,backend,({port,ca})=>checks(port,ca));
    } finally {stand.closeAllConnections();stand.close();}
  }
  const code=part("type Seen =", "const door =")+part("const empty =", "async function startDoor")
    +"await exercise(stand, async(httpsPort,ca)=>{const HOST=DOMAIN+':'+httpsPort;"
    +part("function send(", "// TLS to the door")+part('await check("a request with a body','await check("no connection')
    +"});";
  await new AsyncFunction("exercise","check","createServer","httpRequest","httpsRequest","sleep","CALLER","DOMAIN",code)
    (exercise,check,createServer,httpRequest,httpsRequest,sleep,CALLER,DOMAIN);
  assert.deepEqual(actual,wanted);
}
const start=source.indexOf("\t\tformat filter {");
const end=source.indexOf("\n\t\t}\n",start);
assert.ok(start>0&&end>start);
const backend=await free();
await door(source,backend,params=>privacy(params,false));
if(process.argv.includes("whitespace"))process.exit(0);
if(verify){
  const candidate=source.replace('regexp "identifier: .*"','regexp "(?s)identifier: .*"');
  assert.notEqual(candidate,source);
  await door(candidate,backend,params=>privacy(params,false,true));
  process.exit(0);
}
await door(source.slice(0,start)+source.slice(end+5),backend,params=>privacy(params,true));
const issuer=source.replace("ocsp_stapling off","ocsp_stapling off\n\tacme_ca http://127.0.0.1:9/directory");
await door(issuer,backend,async ({read})=>{
  await sleep(2500);
  const text=read();
  const failure=text.split("\n").find(row=>row.includes("connection refused"));
  assert.ok(failure,"a reason for the certificate failure remains visible");
  console.log("certificate failure readable",JSON.parse(failure).msg, "connection refused");
  await logs("local issuer failure",[false,true],{read:[text,text]});
},true);
await retry("GET retries","lb_retries 2",[true,false]);
await retry("POST retries","lb_retries 1\n\t\tlb_retry_match method POST",[false,true]);
