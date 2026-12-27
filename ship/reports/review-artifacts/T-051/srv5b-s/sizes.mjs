import {readFileSync,writeFileSync} from 'node:fs';
import {loadavg} from 'node:os';
import {stripTypeScriptTypes} from 'node:module';
import assert from 'node:assert/strict';
process.env.PROBE='shown';
const transform=(await import('./vitest.config.mjs')).default.plugins[0].transform;
const path='services/backend/src/staff/clean-text.ts';
const src=readFileSync(path,'utf8');
const moduleFor=s=>import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(s)).toString('base64'));
const original=await moduleFor(src);
const mutant=await moduleFor(transform(src,'/'+path));
const rows=['units\tversion\tCPU_ms\tload1\tload5\tload15'];
for (const n of [100,500,1000,2000,4000,8000]) {
  const text='\u202e'.repeat(n);
  const expected=original.framed(text,80);
  for(const [name,mod] of [['original',original],['rescan',mutant]]) {
    const load=loadavg();
    const start=process.cpuUsage();
    const actual=mod.framed(text,80);
    const {user,system}=process.cpuUsage(start);
    assert.deepEqual(actual,expected);
    rows.push([n,name,(user+system)/1000,...load].join('\t'));
  }
}
console.log(rows.join('\n'));
writeFileSync(new URL('sizes.tsv',import.meta.url),rows.join('\n')+'\n');
