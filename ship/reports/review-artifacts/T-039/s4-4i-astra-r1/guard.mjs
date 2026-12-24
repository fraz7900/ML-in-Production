import {dir,scripts} from './setup.mjs';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const {acquireRunGuard}=await import(scripts+'phone-test-guard.ts');
const {runPhoneCallTest}=await import(scripts+'phone-call-test.ts');
const lockName=process.argv[2]||'s44iastra-'+process.pid;
const deps={notePath:dir+'/note',lockName,print:console.log,env:{}};
if(process.send){
 const release=await acquireRunGuard(deps.notePath,lockName);assert(release);
 process.send('locked');setTimeout(()=>process.exit(1),4000);
}else{
 for(const mode of ['run','stop'])await runPhoneCallTest({mode},{...deps,lockName:lockName.repeat(20)});
 const probe=await runPhoneCallTest({mode:'stop'},deps);if(probe)process.exit(1);
 for(const signal of ['SIGHUP','SIGKILL','SIGTERM']){
  const child=fork(import.meta.filename,[lockName]);await once(child,'message');
  for(const mode of ['run','stop'])assert.equal(await runPhoneCallTest({mode},deps),1);
  const gone=once(child,'exit');child.kill(signal);console.log(await gone);
  assert.equal(await runPhoneCallTest({mode:'stop'},deps),0);
 }
}
