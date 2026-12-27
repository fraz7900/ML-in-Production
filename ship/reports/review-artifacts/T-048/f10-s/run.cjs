const {execFileSync,spawnSync}=require('node:child_process');
const fs=require('node:fs'), path=require('node:path');
const app=path.resolve(__dirname,'../../projects/yaarian/apps/mobile');
const base='2657a48ed68b3435ad5866e65c234d55a1ecb6da';
const head='e183f3e386f80a2de384cab6e6b933c362fc74c9';
const git=(...args)=>execFileSync('git',args,{cwd:path.resolve(__dirname,'../..'),encoding:'utf8'}).trimEnd();
if(git('rev-parse','HEAD')!==head || git('diff','HEAD','--name-only')) throw Error('wrong code');
fs.writeFileSync(path.join(__dirname,'base.ts'),git('show',base+':projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox.ts')+'\n');
const words='f8bReportWords',profile='f9ProfileLines';
const near=[words,profile,'f8ReportWords','reportWords','reportWordsFixes','reportWordsCall','t033-s3e-answer-limit','t033-s3e-safety-notice','t033-s3f-one-report','t033-s3f-two-lines'];
const cases=[
 ['probe-head','^S ',[words]],['probe-base','^S ',[words]],
 ['base','846:',[words]],['newMap','846: report retry',[words]],['newSet','846: report retry',[words]],
 ['p1_guardAlsoScoped','847 N3',[words]],['p1_clearWhateverIsInherited','847 N6',[words]],['p2_refusedBecomesFriendship','237 P2',[profile]],
 ['open-base','^(?!846:)',near],['clean','',near]
];
for(const [mode,pattern,tests] of cases){
  if(process.argv.length>2 && !process.argv.slice(2).includes(mode))continue;
  const args=[path.resolve(app,'../../node_modules/jest/bin/jest.js'),'--runInBand','--no-cache','--verbose','--colors=false'];
  if(mode!=='clean')args.push('--config',path.join(__dirname,'jest.config.cjs'));
  if(pattern)args.push('-t',pattern);
  args.push('--runTestsByPath',...tests.map(n=>'__tests__/'+n+'.test.ts'));
  const r=spawnSync(process.execPath,args,{cwd:app,encoding:'utf8',env:{...process.env,S_MODE:mode,TMPDIR:__dirname},timeout:120000,maxBuffer:8e6});
  const out=r.stdout+'\n'+r.stderr;
  fs.writeFileSync(path.join(__dirname,mode+'.log'),JSON.stringify({base,head,args,mode,status:r.status,error:r.error})+'\n'+out);
  console.log(mode,r.status,out.split('\n').filter(l=>/^(Tests:|Test Suites:|FAIL|  ● )|loaded |after stale|during retry \[|retention executed/.test(l)).slice(0,25).join('\n'));
}
