// From the worktree root. All modifications live in a disposable backend copy.
import {execFileSync,spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,copyFileSync,mkdirSync,existsSync,symlinkSync} from 'node:fs';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import pg from '../../projects/yaarian/node_modules/pg/lib/index.js';
const {Client}=pg;
import {stripVTControlCharacters} from 'node:util';
import assert from 'node:assert/strict';
const scratch=dirname(fileURLToPath(import.meta.url));
const root=resolve('projects/yaarian');
const cwd=scratch+'/services/backend';
const backend='projects/yaarian/services/backend/';
assert.equal(execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),'e85fae779c538dcc113a0a72e092ad4c4da52215');
for (const path of execFileSync('git',['ls-files',backend],{encoding:'utf8'}).trim().split('\n')) {
  const dest=cwd+'/'+path.slice(backend.length);
  mkdirSync(dirname(dest),{recursive:true});
  copyFileSync(path,dest);
}
if (!existsSync(scratch+'/node_modules')) symlinkSync(root+'/node_modules',scratch+'/node_modules','dir');
copyFileSync(root+'/tsconfig.base.json',scratch+'/tsconfig.base.json');
const db='yaarian_t052s1r2a_test';
const env={...process.env,NODE_ENV:'test',YAARIAN_DB_TESTS:'1',YAARIAN_TEST_DATABASE:db,NO_COLOR:'1'};
delete env.DATABASE_URL;
delete env.REDIS_URL;
const read=p=>readFileSync(cwd+'/'+p,'utf8');
const write=(p,data)=>writeFileSync(cwd+'/'+p,data);
const map='src/safety/erase/map.ts';
const test='src/safety/erase/map.test.ts';
const migration='migrations/043_review.sql';
const near='src/safety/erase/map-copy.ts';
const original=read(map);
const previous=path=>execFileSync('git',['show','3d403caa:'+backend+path],{encoding:'utf8'});
const atHead=read(test);
const edit=(from,to)=>{assert(original.includes(from));return original.replace(from,to)};
const s2=readFileSync(scratch+'/s2.sql','utf8');
const s2map=original
  .replace('[["line_id"]',`[["used"], "stays", "Fixed usage summary.", ["sampled","vocabulary"]],
    [["profile_erased_at","erased_at"], "stays", "Erasure times.", ["sampled","number-time"]],
    [["line_id"]`)
  .replace('[["closed_by"]',`[["call_kind"], "retained", "Call kind.", ["sampled","vocabulary"]],
    [["call_time"], "retained", "Call time.", ["sampled","number-time"]],
    [["call_answered"], "retained", "Answer flag.", ["sampled","vocabulary"]],
    [["call_caller"], "retained", "Caller id.", ["sampled","opaque-id"]],
    [["closed_by"]`).replace('S2 must address the current NOT NULL constraint.', 'Empty with the profile.');
const scans=['src/accept-marker.test.ts','src/email-confirmed-at.test.ts','-t','keeps the digest|finds no writer'];
const seed="INSERT INTO accounts(id,handle,terms_version,declared_adult,bio) VALUES ('acct_review','review','2026-12-27',true,'review sample');";
const cases=[
 ['before',{data:previous(map)}],
 ['select-into',{sql:seed+' SELECT bio INTO public.review_snapshot_again FROM accounts;',proof:'SELECT * FROM public.review_snapshot_again'}],
 ['nested',{sql:seed+' CREATE /* snapshot /* temporary */ for analysis */ TABLE public.review_nested_again AS SELECT bio FROM accounts;',proof:'SELECT * FROM public.review_nested_again'}],
 ['qualified',{sql:'CREATE /* local */ TABLE IF NOT EXISTS "public" . "review_check_again" AS SELECT bio FROM accounts;'}],
 ['schema',{sql:'CREATE /* example */ SCHEMA review_only_again;'}],
 ['path',{sql:'SET LOCAL "search_path" TO public; RESET ALL;'}],
 ['material',{sql:'CREATE MATERIALIZED VIEW review_notes AS SELECT note FROM reports;'}],
 ['extended',{sql:'CREATE STATISTICS review_stats ON (upper(text)) FROM messages;'}],
 ['sampled',{sql:'ALTER TABLE messages ALTER COLUMN text SET STATISTICS 100;',data:edit('"Personal message text.", "off"','"Chat.", ["sampled", "vocabulary"]')}],
 ['handle',{sql:'ALTER INDEX accounts_handle ALTER COLUMN 1 SET STATISTICS 100;',data:edit('["off", "Lowercased','[["sampled","opaque-id"], "Lowercased')}],
 ['predicate',{data:edit('Keep the chosen handle taken.', 'least(a.CLOSED_AT, f.Removed_At)')}],
 ['reexport',{data:original+'\nexport { endedForGoodAtSql as another } from "./ended.js";\n'}],
 ['blank',{data:edit('Request time and promised deadline.','')}],
 ['late',{data:edit('"goes", "Personal message text.", "off"','"emptied", "Clear at final removal.", "off", "final"')}],
 ['s2',{sql:s2,data:s2map}],
 ['s2-unmapped',{sql:s2}],
 ['s2-comment',{sql:s2+"\nCOMMENT ON COLUMN accounts.used IS 'Activity summary. Do not copy this value when running CREATE TABLE archive.accounts.';",data:s2map}],
 ['digest',{extra:'export const field = "accept_session_digest";',args:scans}],
 ['email',{extra:'export const sql = "UPDATE accounts SET email_confirmed_at=now()";',args:scans}],
 ['clean',{args:[test,...scans.slice(0,2)]}]
];
const summaries=[];
for(const [name,{sql='',data=original,extra='',args=[test],proof}] of cases){
  if(process.argv.length>2 && !process.argv.slice(2).includes(name)) continue;
  write(migration,sql||'SELECT 1;');
  write(near,extra);
  write(map,data);
  if(name==='before') write(test,previous(test));
  try {
    const run=spawnSync(root+'/node_modules/.bin/vitest',['run','--no-fsModuleCache','--maxWorkers=2',...args],{cwd,env,encoding:'utf8'});
    const log=stripVTControlCharacters(run.stdout+run.stderr);
    writeFileSync(scratch+'/verify-'+name+'.log',log);
    const summary=[name,run.status,...log.split('\n').filter(line=>/Tests  |AssertionError|^Error:|^SyntaxError:/.test(line)).map(line=>line.trim().slice(0,240))];
    if(proof && run.status===0){
      const client=new Client({host:'127.0.0.1',port:5432,user:'yaarian',password:'yaarian_dev_only',database:db});
      await client.connect();
      try {summary.push((await client.query(proof)).rows)} finally {await client.end()}
    }
    summaries.push(summary);
    console.log(JSON.stringify(summary));
    writeFileSync(scratch+'/verified.json',JSON.stringify(summaries,null,2));
    if(!log.includes('Tests  ')) break;
  } finally {write(map,original);write(test,atHead);write(migration,'SELECT 1;');write(near,'')}
}
