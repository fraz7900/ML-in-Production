import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {spawnSync} from 'node:child_process';
import {isolatedDatabase} from '../../projects/yaarian/services/backend/src/test-db.ts';
assert.equal(process.env.YAARIAN_TEST_DATABASE,'yaarian_t051h16a_test');
const project='yaarian-words-a-h16';
const config=['compose','-p',project,'-f','../../../../data/h16-review/restart.yml'];
const db=await isolatedDatabase();
function docker(...args) {
  const run=spawnSync('docker',args,{env:{...process.env,DATABASE_URL:db.config.DATABASE_URL},timeout:30000,encoding:'utf8'});
  if(run.status!==0) {
    console.log('Docker command failed',args[0],run.status,run.stderr.replaceAll(db.config.DATABASE_URL,'[test database]'));
    throw Error('Docker failure');
  }
  return run.stdout.trim();
}
async function held(port,run) {
  const server=createServer();
  server.listen(port,'127.0.0.1');
  await once(server,'listening');
  try {run();} finally {server.close();await once(server,'close');}
}
try {
  assert.equal(docker('ps','-aq','--filter','label=com.docker.compose.project='+project),'');
  try {
    docker(...config,'create','--pull','never','check');
    const id=docker(...config,'ps','-aq','check');
    assert.match(id,/^[0-9a-f]{12,64}$/);
    const verify=(n)=>{
      assert.equal(docker('wait',id),'1');
      const logs=spawnSync('docker',['logs','--since','10m',id],{encoding:'utf8',timeout:5000});
      assert.equal(logs.status,0);
      assert.equal(logs.stdout.length,0);
      assert.ok(logs.stderr==='port_in_use\n'.repeat(n),'unexpected log output');
      console.log(n,'starts, each exit 1, empty stdout and one port_in_use line on stderr');
    };
    await held(29191,()=>{docker('start',id);verify(1);});
    await held(29192,()=>{docker('restart',id);verify(2);});
    await held(29191,()=>{docker('restart',id);verify(3);});
  } finally {
    docker(...config,'down');
    assert.equal(docker('ps','-aq','--filter','label=com.docker.compose.project='+project),'');
    console.log('No project containers remain');
  }
} finally {await db.close();}
