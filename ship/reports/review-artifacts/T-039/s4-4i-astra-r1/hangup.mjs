// The real dispatcher starts this bounded Node stand-in only. The only signal goes to our own child runner.
import {existsSync,writeFileSync} from 'node:fs';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {dir,scripts} from './setup.mjs';
if(process.argv[2]==='standin'){
 const marker=process.argv[3];
 writeFileSync(marker+'.sent','sent');
 await delay(450);
 writeFileSync(marker+'.done','done');
}else if(process.argv[2]==='worker'){
 const {rig,run,START}=await import('./rig.mjs');
 const {defaultExecAdb}=await import(scripts+'phone-call-test-deps.ts');
 const r=rig(true);
 r.deps.onSigint=handler=>{process.on('SIGINT',handler);return ()=>process.off('SIGINT',handler)};
 const dispatch=r.deps.execAdb;
 r.deps.execAdb=(name,args)=>args.includes('--remove')?defaultExecAdb(process.execPath,[import.meta.filename,'standin',process.argv[3]],2500):dispatch(name,args);
 process.send(r.path);
 await run(START,r.deps);
}else{
 const marker=dir+'/remove';
 const p=fork(import.meta.filename,['worker',marker]);
 const [path]=await once(p,'message');
 for(let i=0;i<100&&!existsSync(marker+'.sent');i++)await delay(20);
 if(!existsSync(marker+'.sent'))throw Error('dispatch not reached');
 const exited=once(p,'exit');p.kill('SIGHUP');
 console.log('runner',await exited,'delivered?',existsSync(marker+'.done'));
 await delay(700);console.log('after runner exit, delivered?',existsSync(marker+'.done'));
 const {defaultExecAdb}=await import(scripts+'phone-call-test-deps.ts');
 console.log('short timeout',await defaultExecAdb(process.execPath,['-e','setTimeout(()=>{},1000)'],100));
}
