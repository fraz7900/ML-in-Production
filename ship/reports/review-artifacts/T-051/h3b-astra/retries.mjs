// From the repository root under the assigned lock. Only synthetic loopback requests.
import { createServer } from 'node:http';
import { request } from 'node:https';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { stripTypeScriptTypes } from 'node:module';
import { request as httpRequest } from 'node:http';

const trial = readFileSync('projects/yaarian/scripts/try-front-door.ts','utf8');
function section(start, end) {
  const a=trial.indexOf(start), b=trial.indexOf(end,a);
  assert.ok(a>=0 && b>a);
  return stripTypeScriptTypes(trial.slice(a,b));
}
const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
const exactChecks = new AsyncFunction('createServer','httpsRequest','httpRequest','sleep','exercise',
  section('type Seen =','const door =') +
  section('const empty =','async function startDoor') +
  'const DOMAIN="door.test", CALLER="127.0.0.9";' +
  'async function check(name,fn) {const [ok,details]=await fn(); console.log(ok?"ok":"FAIL",name,details);}' +
  'await exercise(stand,async (httpsPort,ca)=>{const HOST=DOMAIN+":"+httpsPort;' +
  section('function send(', '// TLS to the door') +
  section('await check("a request with a body', '\n}\n\nasync function limits') + '});');
const image = 'caddy:2.11.9-alpine@sha256:003a97808e781aa9f7e75cc2f43d34d461099031faf5e20faefb9f61126836f0';
const source = readFileSync('projects/yaarian/infra/server/front-door/Caddyfile','utf8');
const docker = (...args) => execFileSync('docker',args,{encoding:'utf8',stdio:'pipe',timeout:45000});
const listen = async s => {
  s.listen(0,'127.0.0.1');
  await once(s,'listening');
  return s.address().port;
};

async function run(label, file, serverPort, checks) {
  const name = 'yaarian-door-rev-a-' + randomBytes(6).toString('hex');
  const a = createServer(), b = createServer();
  const port = await listen(a), plain = await listen(b);
  a.close(); b.close();
  const base = ['run','--pull','never','--rm','-i','--name',name,'--read-only','--cap-drop','ALL','--cap-add','NET_BIND_SERVICE',
    '--security-opt','no-new-privileges:true','--memory','256m','--tmpfs','/data','--tmpfs','/config',
    '--env','DOOR_DOMAIN=door.test','--env','DOOR_HTTP_PORT='+plain,'--env','DOOR_HTTPS_PORT='+port,
    '--env','DOOR_SERVER_PORT='+serverPort,'--env','DOOR_BIND=127.0.0.1','--env','DOOR_TLS=tls internal'];
  const config = execFileSync('docker',[...base,'--network','none',image,'caddy','adapt','--adapter','caddyfile','--config','-'],
    {encoding:'utf8',input:file,stdio:'pipe'});
  const policies = JSON.parse(config).apps.tls.automation.policies.filter(p=>p.subjects || p.issuers);
  assert.deepEqual(policies.flatMap(p=>p.subjects),['door.test']);
  assert.deepEqual(policies.flatMap(p=>p.issuers.map(i=>i.module)),['internal']);
  console.log(label,name);
  const door = spawn('docker',[...base,'--network','host',image,'caddy','run','--config','-']);
  let logs='';
  door.stdout.on('data',c=>logs+=c);
  door.stderr.on('data',c=>logs+=c);
  door.stdin.end(config);
  try {
    let ca;
    for(let n=0;n<25 && !ca;n++) {
      await sleep(400);
      if(door.exitCode!==null) throw new Error('door stopped');
      try {ca=docker('exec',name,'cat','/data/caddy/pki/authorities/local/root.crt');} catch {}
    }
    assert.ok(ca);
    await checks(port,ca);
  } finally {
    if(door.exitCode===null) docker('stop',name);
    if(door.exitCode===null) await once(door,'close');
    console.log('logs through stop',logs.includes('serving initial configuration'),'contain caller',logs.includes('127.0.0.9'));
  }
}
await exactChecks(createServer,request,httpRequest,sleep,async (stand,checks)=>{
  try {
    const port=await listen(stand);
    await run('lb_retries 2',source.replace('header_up -Via','header_up -Via\n\t\tlb_retries 2'),port,checks);
    await run('connection reuse',source.replace('keepalive off','keepalive 20s'),port,checks);
  } finally {
    stand.closeAllConnections();
    stand.close();
  }
});
