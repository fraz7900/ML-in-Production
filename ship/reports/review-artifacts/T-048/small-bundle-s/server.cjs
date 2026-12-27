const {spawnSync,execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const cwd=path.resolve(__dirname,'../../projects/yaarian/services/backend');
const {Client}=require(require.resolve('pg',{paths:[cwd]}));
const url=fs.readFileSync(path.join(cwd,'src/config.ts'),'utf8').match(/database.default\("(postgresql:[^"]+)"/)[1];
if(new URL(url).hostname!=='127.0.0.1'||execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'}).trim()!=='26d5bd38b36b27bdf8a36335ef9c425fed4c85c5')throw Error('host/head');
const admin=new Client({connectionString:new URL('/postgres',url).href,connectionTimeoutMillis:3000});
const reuse='answers an ordinary refused|opens a real WebSocket on a connection';
const stuck='no answer at all';
const both='where the answer never goes out';
const versions=['HEAD','2ab2f00a','b07e5ae7','faa74ed4','3087b4e9'];
const jobs=['afterArm','gapEarly','gapClean','missing','plain','early','duringEarly','before','at0','at200','at450','short','disabled','lateEarly'].flatMap(m=>
 (['afterArm','gapEarly','short','lateEarly'].includes(m)?versions:['HEAD']).map(v=>[m,['plain','short'].includes(m)?both:stuck,undefined,v]));
async function main(){
 await admin.connect();
 await admin.query('CREATE DATABASE yaarian_smallbs_test');
 try {
 for(const [mode,filter,at,VERSION='HEAD'] of jobs){
   if(process.argv.length>2&&!process.argv.slice(2).includes(mode))continue;
   const MODE=mode==='cleanTalk'?'clean':mode;
   const name=[mode,at,VERSION].filter(x=>x!==undefined).join('-');
   const env={...process.env,TMPDIR:__dirname,VERSION,MODE,FAULT:MODE,REV:'head',FILE:'new',DEPLOY_ENV:'test',YAARIAN_DB_TESTS:'1',
          DATABASE_URL:new URL('/yaarian_smallbs_test',url).href,YAARIAN_TEST_DATABASE:'yaarian_smallbs_test',
          REDIS_URL:'redis://127.0.0.1:6379',NO_COLOR:'1'};
   if(at!==undefined)env.AT=String(at);
   const r=spawnSync(process.execPath,['../../node_modules/vitest/vitest.mjs','run','--maxWorkers=1','--no-fsModuleCache',
          '--config','../../../../data/smallb-s/gap.mjs',filter?'src/upgrade.test.ts':'src/talk/accept-beside.test.ts','-t',filter??'three closings behind a yes','--reporter=verbose'],{cwd,encoding:'utf8',env,timeout:35000});
   if(r.error)throw r.error;
   const log=r.stdout+r.stderr;
   fs.writeFileSync(path.join(__dirname,name+'.log'),log);
   console.log(name,r.status,log.split('\n').filter(l=>/PROBE |Tests  |AssertionError|fault_ran|LOADED |ARM |CUT |REVIEW /.test(l)).join(' '));
   if(!log.includes('TEST '+VERSION+' '+MODE)||!/Tests  .*?(passed|failed)/.test(log)||(!['clean','stall','clientstall','first','preaccept','limit2400','never'].includes(MODE)&&!log.includes('LOADED '+MODE)))throw Error('check '+name);
 }
 }finally{
   await admin.query('DROP DATABASE yaarian_smallbs_test');
   console.log('Dropped yaarian_smallbs_test');
 }
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>admin.end());

