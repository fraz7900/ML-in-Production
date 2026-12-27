import fs from 'node:fs';
import {spawnSync,execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {Client} from './clean/projects/yaarian/node_modules/pg/esm/index.mjs';
import {readConfig} from './clean/projects/yaarian/services/backend/src/config.ts';
const scratch=resolve('data/f6f-s'), app=scratch+'/clean/projects/yaarian', cwd=app+'/services/backend';
const dist=cwd+'/dist', erase=cwd+'/src/safety/erase', mode=process.argv[2];
const config=readConfig({DEPLOY_ENV:'test'});
const url=new URL(config.DATABASE_URL);
assert.equal(url.hostname,'127.0.0.1');
url.pathname='/postgres';
const admin=new Client({connectionString:url.href,connectionTimeoutMillis:2500});
const env={...process.env,YAARIAN_DB_TESTS:'1',YAARIAN_TEST_DATABASE:'yaarian_f6fs_test',DATABASE_URL:config.DATABASE_URL,REDIS_URL:config.REDIS_URL,TSX_DISABLE_CACHE:'1',TMPDIR:scratch,npm_config_cache:scratch+'/npm',npm_config_update_notifier:'false',CI:'true'};
const log=scratch+'/'+mode+'.log';
fs.writeFileSync(log,'');
function note(s){console.log(s); fs.appendFileSync(log,s+'\n')}
function test(label,...args){
  const tests=['run','--config',scratch+'/review.config.mjs','--reporter=verbose',...args];
  note(label+' backend/dist exists='+fs.existsSync(dist)+' '+tests.join(' '));
  const r=spawnSync(process.execPath,[app+'/node_modules/vitest/vitest.mjs',...tests],{cwd,env,encoding:'utf8'});
  if(r.error)throw r.error;
  fs.appendFileSync(log,r.stdout+r.stderr);
  note(label+' exit='+r.status+' '+r.stdout.split('\n').filter(x=>/Tests |Test Files |Duration /.test(x)).join(' '));
  return r.status;
}
await admin.connect();
try {
  await admin.query('CREATE DATABASE yaarian_f6fs_test');
  try{
    if(mode==='clean'){
      for (const path of [dist,cwd+'/node_modules/.vite',app+'/node_modules/.vite',app+'/node_modules/.cache']){
        assert(!fs.existsSync(path)); note('absent '+path.slice(app.length+1));
      }
      assert.equal(test('erase','src/safety/erase'),0);
      assert(!fs.existsSync(dist)); note('backend/dist still absent');
    }else if(mode==='build'){
      fs.mkdirSync(dist+'/safety/erase',{recursive:true});
      const file=dist+'/safety/erase/main.js';
      fs.writeFileSync(file,'console.log("STALE"); process.exit(42);');
      const stale=spawnSync(process.execPath,[file,'bogus'],{cwd,env,encoding:'utf8'});
      assert.equal(stale.status,42);note('before build '+stale.stdout.trim()+' exit=42');
      assert.equal(test('build','src/build.test.ts'),0);
      assert(!fs.readFileSync(file,'utf8').includes('STALE'));
      note('old command replaced');
    }else if(mode==='faults'||mode==='compiled'){
      const run=(await import('./faults.mjs')).default;
      await run({scratch,app,cwd,dist,erase,env,note,test,mode});
    }else throw Error(mode);
  }finally{
    await admin.query('DROP DATABASE yaarian_f6fs_test');
    note('dropped yaarian_f6fs_test');
  }
}finally{await admin.end()}
