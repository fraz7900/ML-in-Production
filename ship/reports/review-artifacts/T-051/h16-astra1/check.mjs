// From projects/yaarian/services/backend, with the review lock and isolated database variables.
import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {spawnSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts';

assert.equal(process.env.YAARIAN_TEST_DATABASE, 'yaarian_t051h16a_test');
const db = await isolatedDatabase();
const file = name => fileURLToPath(new URL('./dist/' + name, import.meta.url));
const env = {DEPLOY_ENV:'test', DATABASE_URL:db.config.DATABASE_URL,
  PORT:'29191', LIVEKIT_WEBHOOK_PORT:'29192', LIVEKIT_WEBHOOK_ENABLED:'true'};
function failure(label, extra={}) {
  const child=spawnSync(process.execPath,[file('index.js')],{env:{...env,...extra},timeout:12000,encoding:'utf8'});
  assert.deepEqual([child.status,child.stderr==='port_in_use\n',child.stdout.length],[1,true,0],label);
  console.log(label,'exit 1, stderr only port_in_use, empty stdout');
}
async function success(label,extra={}) {
  const child=spawn(process.execPath,[file('index.js')],{env:{...env,...extra},timeout:12000});
  const end=once(child,'exit');
  let started=false;
  child.stdout.on('data', data=>{
    if (data.toString().startsWith('{"commit":')) {
      started=true;
      child.kill('SIGTERM');
    }
  });
  const [code] = await end;
  assert.ok(started && code===0,label);
  console.log(label,'started and stopped');
}
async function hold(host, port, run, ipv6Only=false) {
  const server=createServer();
  server.listen({host,port,ipv6Only});
  await once(server,'listening');
  try { await run(); } finally {
    server.close();
    await once(server,'close');
  }
}
function check(mode,wait) {
  const child=spawnSync(process.execPath,[file('safety/erase/main.js'),'check'],{
    env:{...env,ERASING:mode},timeout:12000,encoding:'utf8'});
  assert.equal(child.status,0);
  assert.equal(child.stderr,'');
  const lines=child.stdout.trimEnd().split('\n');
  assert.ok(lines[0].includes(' waiting_for_clock='+wait+' '));
  assert.equal(lines.at(-1),'result=ok');
  console.log(mode,lines[0],lines.at(-1));
}
try {
  for (const mode of ['off','chats','all']) check(mode,false);
  await hold('127.0.0.1',29191,async()=>{
    failure('API alone',{LIVEKIT_WEBHOOK_ENABLED:'false'});
    failure('API with webhook');
    failure('repeat start with API held');
    await hold('127.0.0.1',29192,()=>failure('both'));
  });
  await hold('0.0.0.0',29192,async()=>{
    failure('webhook IPv4 wildcard');
    await success('disabled webhook with port taken',{LIVEKIT_WEBHOOK_ENABLED:'false'});
  });
  await hold('::',29191,()=>failure('API dual stack'));
  await hold('::',29192,()=>failure('webhook dual stack'));
  await hold('::',29191,()=>success('IPv6 only'),true);
  await success('restart after release');
  await db.pool.query("UPDATE erase_line SET line=statement_timestamp()-interval '74 hours' WHERE id=1");
  check('off',true);
  await db.pool.query("UPDATE erase_line SET line=statement_timestamp()-interval '23 hours' WHERE id=1");
  check('all',true);
} finally { await db.close(); }
