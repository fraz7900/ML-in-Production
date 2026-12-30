// Node 24. From repository root, with the assigned lock. No settings file, certificate volume or external certificate.
import { execFileSync, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { connect } from 'node:http2';
import { request } from 'node:https';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
const image = 'caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0';
const name = 'yaarian-door-rev-a-' + randomBytes(6).toString('hex');
const path = process.cwd() + '/projects/yaarian/infra/server/front-door/Caddyfile';
const docker = (...args) => execFileSync('docker',args,{encoding:'utf8',stdio:'pipe',timeout:45000});
const base = ['run','--pull','never','--rm','--name',name,'--read-only','--cap-drop','ALL','--cap-add','NET_BIND_SERVICE',
  '--security-opt','no-new-privileges:true','--memory','256m','--tmpfs','/data','--tmpfs','/config',
  '--mount','type=bind,source='+path+',target=/etc/caddy/Caddyfile,readonly'];
function options(domain, http, https, backend, local) {
  return ['--env','DOOR_DOMAIN='+domain,'--env','DOOR_HTTP_PORT='+http,'--env','DOOR_HTTPS_PORT='+https,
    '--env','DOOR_SERVER_PORT='+backend,'--env','DOOR_BIND='+(local?'127.0.0.1':'0.0.0.0'),
    '--env','DOOR_TLS='+(local?'tls internal':'')];
}
function adapt(settings) {
  return JSON.parse(docker(...base,'--network','none',...settings,image,'caddy','adapt','--config','/etc/caddy/Caddyfile'));
}
const real = adapt(options('api.example.invalid',80,443,3000,false));
console.log('log exclusions',real.logging.logs.default.exclude);
for(const item of Object.values(real.apps.http.servers)) {
  console.log('listeners',item.listen,'protocols',item.protocols,'automatic HTTPS',item.automatic_https,
    'host matches',item.routes.flatMap(r=>r.match?.flatMap(m=>m.host??[])??[]));
}
console.log('TLS policy', real.apps.tls?.automation?.policies ?? 'default');
const seen = [];
const server = createServer((req,res)=>{
  seen.push(req.url);
  res.writeHead(200,{'Content-Type':'text/plain','Cache-Control':'no-store'});
  res.end('ok');
});
const listen = async s => {
  s.listen(0,'127.0.0.1');
  await once(s,'listening');
  return s.address().port;
};
const spare = createServer();
const second = createServer();
const backend = await listen(server);
const http = await listen(spare);
const port = await listen(second);
spare.close();
second.close();
const domain = 'door.test';
const local = options(domain,http,port,backend,true);
const policies = adapt(local).apps.tls.automation.policies.filter(p=>p.subjects || p.issuers);
assert.deepEqual(policies.flatMap(p=>p.subjects),[domain]);
assert.deepEqual(policies.flatMap(p=>p.issuers.map(i=>i.module)),['internal']);
console.log('test container', name);
let id;
let h2;
try {
  id = docker(...base,'-d','--network','host',...local,image,'caddy','run','--config','/etc/caddy/Caddyfile').trim();
  let ca;
  for(let tries=0;tries<25 && !ca;tries++) {
    await sleep(400);
    try {ca = docker('exec',id,'cat','/data/caddy/pki/authorities/local/root.crt');} catch {}
  }
  assert.ok(ca);
  const tls = {ca,servername:domain,localAddress:'127.0.0.9'};
  const host = domain+':'+port;
  const h1 = (headers)=> new Promise((resolve,reject)=>{
    const r = request({...tls,hostname:'127.0.0.1',port,path:'/v1/catalog',agent:false,headers:{host,...headers}},res=>{
      res.resume();
      resolve(res.statusCode);
    });
    r.on('error',reject);
    r.end();
  });
  const two = (headers)=> new Promise(resolve=>{
    const stream = h2.request({':authority':host,':path':'/v1/catalog',...headers});
    stream.on('response',h=>resolve(h[':status']));
    stream.on('error',e=>resolve(e.code));
    stream.resume();
    stream.end();
  });
  const results = [];
  for(const bytes of [100,12000,15000,17000]) {
    h2 = connect('https://127.0.0.1:'+port,tls);
    h2.on('error',()=>{});
    await once(h2,'remoteSettings');
    if(bytes===100) console.log('HTTP/2 peer header list size',h2.remoteSettings.maxHeaderListSize);
    const headers = {'x-own':'a'.repeat(bytes)};
    const first = await h1(headers);
    const other = await two(headers);
    h2.destroy();
    console.log(bytes,'HTTP/1.1',first,'HTTP/2',other);
    results.push([first,other]);
  }
  const logs = spawnSync('docker',['logs',id],{encoding:'utf8'});
  assert.equal(logs.status,0);
  assert.ok((logs.stdout+logs.stderr).includes('serving initial configuration'));
  console.log('stand-in requests',seen.length,'log contains caller',(logs.stdout+logs.stderr).includes('127.0.0.9'));
  assert.deepEqual(results.slice(0,3),[[200,200],[200,200],[200,200]]);
} finally {
  h2?.destroy();
  server.close();
  if(id) docker('stop',id);
}
