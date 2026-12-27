const {spawnSync,execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const cwd=path.resolve(__dirname,'../../projects/yaarian/services/backend');
const {Client}=require(require.resolve('pg',{paths:[cwd]}));
const url=fs.readFileSync(path.join(cwd,'src/config.ts'),'utf8').match(/database.default\("(postgresql:[^"]+)"/)[1];
if(new URL(url).hostname!=='127.0.0.1'||execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'}).trim()!=='ec571f861a57183da3717f9d746d1fd22f1e5ece')throw Error('host/head');
const admin=new Client({connectionString:new URL('/postgres',url).href,connectionTimeoutMillis:3000});
const jobs=['plain','afterArm','beforeArm','gap','before','at0','at200','at450','late','opus'].flatMap(m=>[m,m+'Early']).concat(['missing','never','zeroFirst','short']).map(m=>[m,['plain','short'].includes(m)?'where the answer never goes out':'no answer at all']);
async function main(){
 await admin.connect();
 await admin.query('CREATE DATABASE yaarian_smallb2s_test');
 try {
 for(const [mode,filter,at,VERSION='HEAD'] of jobs){
   if(process.argv.length>2&&!process.argv.slice(2).includes(mode))continue;
   const MODE=mode==='cleanTalk'?'clean':mode;
   const name=[mode,at,VERSION].filter(x=>x!==undefined).join('-');
   const env={...process.env,TMPDIR:__dirname,VERSION,MODE,FAULT:MODE,REV:'head',FILE:'new',DEPLOY_ENV:'test',YAARIAN_DB_TESTS:'1',
          DATABASE_URL:new URL('/yaarian_smallb2s_test',url).href,YAARIAN_TEST_DATABASE:'yaarian_smallb2s_test',
          REDIS_URL:'redis://127.0.0.1:6379',NO_COLOR:'1'};
   if(at!==undefined)env.AT=String(at);
   const r=spawnSync(process.execPath,['../../node_modules/vitest/vitest.mjs','run','--maxWorkers=1','--no-fsModuleCache',
          '--config','../../../../data/smallb2-s/gap.mjs','src/upgrade.test.ts','-t',filter,'--reporter=verbose'],{cwd,encoding:'utf8',env,timeout:35000});
   if(r.error)throw r.error;
   const log=r.stdout+r.stderr;
   fs.writeFileSync(path.join(__dirname,name+'.log'),log);
   console.log(name,r.status,log.split('\n').filter(l=>/Error: Server|PROBE |Tests  |AssertionError|fault_ran|LOADED |ARM |CUT |REVIEW /.test(l)).join(' '));
   if(!log.includes('TEST '+VERSION+' '+MODE)||!/Tests  .*?(passed|failed)/.test(log)||(!['clean','stall','clientstall','first','preaccept','limit2400','never'].includes(MODE)&&!log.includes('LOADED '+MODE)))throw Error('check '+name);
 }
 }finally{
   await admin.query('DROP DATABASE yaarian_smallb2s_test');
   console.log('Dropped yaarian_smallb2s_test');
 }
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>admin.end());

