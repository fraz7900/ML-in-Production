const {spawnSync,execFileSync}=require('node:child_process');
const fs=require('node:fs'),path=require('node:path');
const cwd=path.resolve(__dirname,'../../projects/yaarian/services/backend');
const {Client}=require(require.resolve('pg',{paths:[cwd]}));
const url=fs.readFileSync(path.join(cwd,'src/config.ts'),'utf8').match(/database.default\("(postgresql:[^"]+)"/)[1];
if(new URL(url).hostname!=='127.0.0.1'||execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'}).trim()!=='3087b4e93a3bc3dd8c1b4c24268e12b778279564')throw Error('host/head');
const admin=new Client({connectionString:new URL('/postgres',url).href,connectionTimeoutMillis:3000});
const reuse='answers an ordinary refused|opens a real WebSocket on a connection';
const stuck='no answer at all';
const daily='lets nobody pass the daily limit';
const create=daily+'|a create of either person|a late yes waits behind a create|behind a create of the same two';
const close='a yes beside a closing of the asker', cancel='a yes beside a (cancel|decline)';
const cases=[
  ['first','upgrade',stuck],
  ['preaccept','upgrade','where the answer never goes out'],
  ['clean','upgrade',reuse+'|'+stuck],['cut','upgrade',reuse],['early','upgrade',stuck],
  ['stall','upgrade',stuck],['stale','upgrade',reuse],
  ['clean','accept-beside block-closing routes',create+'|'+close+'|'+cancel],
  ['busy','accept-beside',close],['exclusive','accept-beside',cancel],['nokeys','accept-beside',close],
  ['short','accept-beside block-closing routes',create],['released','routes',daily]
];
async function main(){
  await admin.connect();
  await admin.query('CREATE DATABASE yaarian_dressfix4s_test');
  try{
    for(const [MODE,files,filter] of cases){
      if(process.argv.length>2&&!process.argv.slice(2).includes(MODE))continue;
      for(const REV of MODE==='clean'?['HEAD']:['first','preaccept','stale'].includes(MODE)?['b07e5ae7','HEAD','faa74ed4']:['b07e5ae7','HEAD']){
        const args=files.split(' ').map(f=>(f==='upgrade'?'src/':'src/talk/')+f+'.test.ts');
        const r=spawnSync(process.execPath,['../../node_modules/vitest/vitest.mjs','run','--maxWorkers=1','--no-fsModuleCache',
          '--config','../../../../data/dressfix4-s/probe.mjs',...args,'-t',filter,'--reporter=verbose'],{
          cwd,encoding:'utf8',env:{...process.env,REV,MODE,DEPLOY_ENV:'test',YAARIAN_DB_TESTS:'1',
          DATABASE_URL:new URL('/yaarian_dressfix4s_test',url).href,YAARIAN_TEST_DATABASE:'yaarian_dressfix4s_test',
          REDIS_URL:'redis://127.0.0.1:6379',NO_COLOR:'1'}});
        if(r.error)throw r.error;
        const log=r.stdout+r.stderr,name=MODE+'-'+files.split(' ')[0]+'-'+REV;
        fs.writeFileSync(path.join(__dirname,name+'.log'),log);
        console.log(name,r.status,log.split('\n').filter(l=>/PROBE |Tests  |AssertionError|last saw/.test(l)).join(' '));
        if(!log.includes('TEST '+REV+' '+MODE)||!/Tests  .*?(passed|failed)/.test(log)||(MODE!=='clean'&&!log.includes('PROBE ')))throw Error('check '+name);
      }
    }
  }finally{
    await admin.query('DROP DATABASE yaarian_dressfix4s_test');
    console.log('Dropped yaarian_dressfix4s_test');
  }
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>admin.end());
