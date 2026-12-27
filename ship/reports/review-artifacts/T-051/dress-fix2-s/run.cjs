const {spawnSync,execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const cwd = path.resolve(__dirname, '../../projects/yaarian/services/backend');
const {Client} = require(require.resolve('pg',{paths:[cwd]}));
const url = fs.readFileSync(path.join(cwd,'src/config.ts'),'utf8').match(/database.default\("(postgresql:[^"]+)"/)[1];
if (new URL(url).hostname !== '127.0.0.1' || execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8'}).trim()
    !== 'fcb7337f98e8c268fb970a8adc190ccf16e0f945') throw Error('wrong host or revision');
const admin = new Client({connectionString:new URL('/postgres',url).href,connectionTimeoutMillis:3000});
const reuse = 'answers an ordinary refused|opens a real WebSocket on a connection';
const oldApp = 'lets go of a refused old app';
async function main() {
  await admin.connect();
  await admin.query('CREATE DATABASE yaarian_dressfix2s_test');
  try {
    for (const [REV,FAULT,filter] of [
      ['base','clean',reuse+'|'+oldApp], ['head','clean',reuse+'|'+oldApp+'|gives a whole request a limit'],
      ['base','reuse',reuse], ['head','reuse',reuse], ['base','late',oldApp], ['head','late',oldApp], ['head','wrong',oldApp]
    ]) {
      const name = REV+'-'+FAULT;
      const r=spawnSync(process.execPath,['../../node_modules/vitest/vitest.mjs','run','--maxWorkers=1','--no-fsModuleCache',
        '--config','../../../../data/dressfix2-s/compare.mjs','src/upgrade.test.ts','-t',filter,'--reporter=verbose'],{
        cwd,encoding:'utf8',env:{...process.env,REV,FAULT,DEPLOY_ENV:'test',YAARIAN_DB_TESTS:'1',
          DATABASE_URL:new URL('/yaarian_dressfix2s_test',url).href,YAARIAN_TEST_DATABASE:'yaarian_dressfix2s_test',
          REDIS_URL:'redis://127.0.0.1:6379',NO_COLOR:'1'}
      });
      if(r.error) throw r.error;
      const log = r.stdout + r.stderr;
      fs.writeFileSync(path.join(__dirname,name+'.log'), log);
      console.log(name, r.status, log.split('\n').filter(x=>/TEST |ARM |CUT |DELAY |WRONG |Tests  |AssertionError/.test(x)));
      if (!log.includes('TEST '+REV+' '+FAULT) || !/Tests  .*?(passed|failed)/.test(log)) throw Error('check log '+name);
    }
  } finally {
    await admin.query('DROP DATABASE yaarian_dressfix2s_test');
    console.log('Dropped yaarian_dressfix2s_test');
  }
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>admin.end());
