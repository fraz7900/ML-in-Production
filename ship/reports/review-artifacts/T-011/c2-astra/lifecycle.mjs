// Copy to scratch projects/yaarian. Run with node --import tsx lifecycle.mjs
import assert from 'node:assert/strict';
import {syncBuiltinESMExports} from 'node:module';
import cp from 'node:child_process';
import {Client} from 'pg';
delete process.env.YAARIAN_E2E_BASE_URL;
const spawn=cp.spawn;
let trace=[], name;
cp.spawn=function(...args) {
  const child=spawn(...args);
  trace.push('spawn');
  child.once('exit',()=>trace.push('exit'));
  return child;
};
syncBuiltinESMExports();
const {withBackend,isolatedStorage}=await import('./scripts/e2e-backend.ts');
const admin=new Client({connectionString:new URL('/postgres',isolatedStorage('yaarian_e2e_'+'0'.repeat(24)).DATABASE_URL).href});
await admin.connect();
const exists=async()=> (await admin.query('select 1 from pg_database where datname=$1',[name])).rowCount;
const query=Client.prototype.query;
Client.prototype.query=async function(sql,...args){
  const match=/^(CREATE|DROP) DATABASE "(yaarian_e2e_[a-f0-9]{24})"$/.exec(sql);
  if(match){
    if(match[1]==='CREATE'){name=match[2];assert.equal(await exists(),0)}
    else assert.equal(match[2],name);
    trace.push(match[1]);
  }
  return query.call(this,sql,...args);
};
try{
  for(const fail of [false,true]){
    trace=[];
    const run=withBackend(async()=>{
      assert.equal(await exists(),1);
      trace.push('ready');
      if(fail) throw Error('intentional failure');
    });
    if(fail) await assert.rejects(run,/intentional failure/); else await run;
    assert.deepEqual(trace,['CREATE','spawn','ready','exit','DROP']);
    assert.equal(await exists(),0);
    console.log(fail?'failure':'success',trace.join(' -> '),'absent afterward');
  }
} finally {await admin.end()}
