import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {stripTypeScriptTypes} from 'node:module';
const file='projects/yaarian/services/backend/src/safety/erase/map.ts';
async function inventory(commit){
  const text=execFileSync('git',['show',commit+':'+file],{encoding:'utf8'});
  const {eraseMap}=await import('data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(text)));
  const tables={}, columns={}, keys={}, expressions={}, count=[];
  for(const [name,t] of Object.entries(eraseMap)){
    tables[name]=[t.disposition,t.emptiedBy];
    if(t.countBeforeFinish??(t.disposition==='goes')) count.push(name);
    for(const [names,word,reason,stats,step] of t.columns){
      assert(reason.trim());
      for (const n of names) columns[name+'.'+n]=[word,step,stats==='off'];
    }
    for(const [k,v] of Object.entries(t.foreignKeys??{})) keys[name+'.'+k]=v.slice(0,3);
    for(const [k,v] of Object.entries(t.expressions??{})) expressions[name+'.'+k]=[v[0]==='off',v[1]];
  }
  for(const [k,v] of Object.entries({tables,columns,keys,expressions,count})) console.log(commit,k,Object.keys(v).length);
  return {tables,columns,keys,expressions,count};
}
assert.deepEqual(await inventory('078b74bf'),await inventory('e85fae77'));
console.log('unchanged');
