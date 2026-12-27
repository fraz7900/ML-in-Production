const {spawnSync,execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const cwd = path.resolve(__dirname, '../../projects/yaarian/services/backend');
const {Client} = require(require.resolve('pg',{paths:[cwd]}));
const url = fs.readFileSync(path.join(cwd,'src/config.ts'),'utf8').match(/database.default\("(postgresql:[^"]+)"/)[1];
if (new URL(url).hostname !== '127.0.0.1' || execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'}).trim()
    !== 'b07e5ae7fdc798d7aa24ad4e42049eb51bca21c8') throw Error('wrong host or revision');
const admin = new Client({connectionString:new URL('/postgres',url).href,connectionTimeoutMillis:3000});
const reuse = 'answers an ordinary refused|opens a real WebSocket on a connection';
const oldApp = 'lets go of a refused old app';
async function main() {
  await admin.connect();
  await admin.query('CREATE DATABASE yaarian_dressfix3s_test');
  try {
    const selected = reuse+'|'+oldApp+'|gives a whole request a limit|gets every upgrade through|answers 417|forgets an answered|lets go of one packet|no answer at all|does not let that limit touch';
    for (const [REV,FAULT,filter] of [
      ['head','clean',selected],['head','stall',selected],
      ['head','reuse',reuse],['head','late',oldApp],['head','wrong',oldApp],
      ['head','retain','forgets an answered'],['head','delay417','answers 417'], 
      ['base','edge','answers 417'],['head','edge','answers 417'],
      ['head','left500',reuse],['head','idle100',reuse],
      ['base','http500',reuse],['head','http500',reuse]
    ]) {
      const name = REV+'-'+FAULT;
      const r=spawnSync(process.execPath,['../../node_modules/vitest/vitest.mjs','run','--maxWorkers=1','--no-fsModuleCache',
        '--config','../../../../data/dressfix3-s/compare.mjs','src/upgrade.test.ts','-t',filter,'--reporter=verbose'],{
        cwd,encoding:'utf8',env:{...process.env,REV,FAULT,DEPLOY_ENV:'test',YAARIAN_DB_TESTS:'1',
          DATABASE_URL:new URL('/yaarian_dressfix3s_test',url).href,YAARIAN_TEST_DATABASE:'yaarian_dressfix3s_test',
          REDIS_URL:'redis://127.0.0.1:6379',NO_COLOR:'1'}
      });
      if(r.error) throw r.error;
      const log = r.stdout + r.stderr;
      fs.writeFileSync(path.join(__dirname,name+'.log'), log);
      console.log(name, r.status, log.split('\n').filter(x=>/TEST |REVIEW |ARM |CUT |DELAY |WRONG |Tests  |AssertionError/.test(x)));
      if (!log.includes('TEST '+REV+' '+FAULT) || !/Tests  .*?(passed|failed)/.test(log)) throw Error('check log '+name);
    }
  } finally {
    await admin.query('DROP DATABASE yaarian_dressfix3s_test');
    console.log('Dropped yaarian_dressfix3s_test');
  }
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>admin.end());
