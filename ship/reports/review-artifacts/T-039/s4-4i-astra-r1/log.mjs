import {dir,scripts} from './setup.mjs';
import {EventEmitter} from 'node:events';
import child from 'node:child_process';
import net from 'node:net';
import {syncBuiltinESMExports} from 'node:module';
import {readFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
let fake;
child.spawn=(_exe,_argv,{env})=>{
 console.log('bonjour and harness',env.EXPO_UNSTABLE_BONJOUR,env.EXPO_PUBLIC_CALL_HARNESS);
 fake=Object.assign(new EventEmitter(),{pid:45462,stdout:new EventEmitter(),stderr:new EventEmitter(),exitCode:null,signalCode:null,
 kill(){fake.stderr.emit('data',Buffer.from("last shutdown line\n"));fake.emit('exit',0)}});
 return fake;
};
net.createServer=()=>{const e=new EventEmitter();e.listen=()=>queueMicrotask(()=>e.emit('error',{code:'EADDRINUSE'}));return e};
syncBuiltinESMExports();
const {startMetroProcess}=await import(scripts+'phone-test-servers.ts');
for(const logPath of [join(dir,'log'),dir]){
 const handle=await startMetroProcess(45462,{logPath,secrets:['PHONEA','PHONEB'],metroBin:"standin"});
 const raw=['loading PHONEA PHONEB','access_token=sampletoken','at /home/Example/repo/module.js:2','192.0.2.9 ::1 127.0.0.1 0.0.0.0','at C:\\Users\\Example Person\\repo\\module.js','at file:///home/Example/repo','red screen during run',''];
 fake.stdout.emit('data',Buffer.from(raw.join('\n')));await handle.stop();
 if(logPath===dir)console.log('invalid destination still resolves success');
 else console.log((statSync(logPath).mode&511).toString(8),readFileSync(logPath,'utf8'));
}
