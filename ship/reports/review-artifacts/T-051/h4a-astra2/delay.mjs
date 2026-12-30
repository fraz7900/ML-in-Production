// Simulate slow Docker dispatch for only the observed proof commands.
import {spawnSync} from 'node:child_process';
import {setTimeout as sleep} from 'node:timers/promises';
import {request} from 'node:http';
const [mode,port,...args] = process.argv.slice(2);
if (mode === 'stop') {
  await sleep(900);
  const status = await new Promise(resolve=>{
    const req=request({host:'127.0.0.1',port,path:'/health'},res=>{
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error',()=>resolve(0));
    req.end();
  });
  console.log('PROBE second independent health before actual stop',status);
} else await sleep(2800);
console.log('PROBE dispatch',mode);
process.exitCode = spawnSync('docker',args,{stdio:'inherit'}).status ?? 1;
