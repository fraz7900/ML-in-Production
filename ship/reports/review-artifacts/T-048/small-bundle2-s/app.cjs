const {execFileSync,spawnSync}=require('node:child_process');
const fs=require('node:fs'), path=require('node:path');
const app=path.resolve(__dirname,'../../projects/yaarian/apps/mobile');
const base='5a1fabf75b5d845ea9a1a1b6960d7d2ac83edb24';
const head='ec571f861a57183da3717f9d746d1fd22f1e5ece';
const git=(...args)=>execFileSync('git',args,{cwd:path.resolve(__dirname,'../..'),encoding:'utf8'}).trimEnd();
if(git('rev-parse','HEAD')!==head || git('diff','HEAD','--name-only')) throw Error('wrong code');
fs.writeFileSync(path.join(__dirname,'base.ts'),git('show',base+':projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox.ts')+'\n');
const words='f8bReportWords',profile='f9ProfileLines';
const near=[words,profile,'f8ReportWords','reportWords','reportWordsFixes','reportWordsCall','t033-s3e-answer-limit','t033-s3e-safety-notice','t033-s3f-one-report','t033-s3f-two-lines'];
const close=['safetyOutboxClose'];
const cases=[['edge','^Edge ',[words]],['edge-base','^Edge ',[words]],['probe-head','^S ',[words]],['probe-base','^S ',[words]],['head','',close],['base','',close],
 ['opus','',[words]],['opus-base','',[words]],
 ...['reset','stuckLock','nonzero','noAttempt','guardClosed'].map(m=>[m,'',close]),
 ...['twice','loseOlder'].map(m=>[m,'^S older',[words]]),['open','',near.filter(t=>t!==profile)],['open-base','',near.filter(t=>t!==profile)]];
for(const [mode,pattern,tests] of cases){
  if(process.argv.length>2 && !process.argv.slice(2).includes(mode))continue;
  const args=[path.resolve(app,'../../node_modules/jest/bin/jest.js'),'--runInBand','--no-cache','--verbose','--colors=false'];
  if(mode!=='clean')args.push('--config',path.join(__dirname,'jest.config.cjs'));
  if(pattern)args.push('-t',pattern);
  args.push('--runTestsByPath',...tests.map(n=>'__tests__/'+n+'.test.ts'));
  const r=spawnSync(process.execPath,args,{cwd:app,encoding:'utf8',env:{...process.env,S_MODE:mode,TMPDIR:__dirname},timeout:120000,maxBuffer:8e6});
  const out=r.stdout+'\n'+r.stderr;
  fs.writeFileSync(path.join(__dirname,mode+'.log'),JSON.stringify({base,head,args,mode,status:r.status,error:r.error})+'\n'+out);
  console.log(mode,r.status,out.split('\n').filter(l=>/^(Tests:|Test Suites:|FAIL|  ● )|loaded |after stale|during retry \[|fault_ran|started toBox|attempt sends/.test(l)).slice(0,25).join('\n'));
}

