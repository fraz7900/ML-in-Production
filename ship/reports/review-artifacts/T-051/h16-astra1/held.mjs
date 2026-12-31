// Exercise the existing API test while an unrelated listener occupies the configured webhook port.
import {createServer} from 'node:net';
import {once} from 'node:events';
import {spawnSync} from 'node:child_process';
const server=createServer();
server.listen(29192,'127.0.0.1');
await once(server,'listening');
try {
  const run=spawnSync('../../node_modules/.bin/vitest',['run','--no-fsModuleCache','--maxWorkers','2',
    'src/app.test.ts','-t','prints only port_in_use when PORT is taken'],{
    env:{...process.env,LIVEKIT_WEBHOOK_PORT:'29192'},stdio:'inherit',timeout:45000
  });
  process.exitCode=run.status??1;
} finally { server.close(); }
