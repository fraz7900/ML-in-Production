// Run from a fresh scratch projects/yaarian after npm ci. Mutates isolated copies only.
import { cpSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
const original = 'z.int().min(1).max(ROOM_TOKEN_TTL_SECONDS)';
const suite = 'src/contracts.test.ts';
const cases = {
  control: original,
  max61: 'z.int().min(1).max(61)',
  min0: 'z.int().min(0).max(ROOM_TOKEN_TTL_SECONDS)',
  max59: 'z.int().min(1).max(59)',
  min2: 'z.int().min(2).max(ROOM_TOKEN_TTL_SECONDS)',
  fractional: 'z.number().min(1).max(ROOM_TOKEN_TTL_SECONDS)',
  strings: 'z.coerce.number().int().min(1).max(ROOM_TOKEN_TTL_SECONDS)',
};
for (const [label,replacement] of Object.entries(cases)) {
  const cwd = 'probe-'+label;
  mkdirSync(cwd);
  cpSync('packages/shared/src',cwd+'/src',{recursive:true});
  const file = cwd+'/src/calls.ts';
  const text = readFileSync(file,'utf8');
  assert.equal(text.split(original).length,2);
  writeFileSync(file,text.replace(original,replacement));
  const res = spawnSync(resolve('node_modules/.bin/vitest'),['run',suite,'--reporter=json'],{cwd,encoding:'utf8'});
  const report = JSON.parse(readFileSync(cwd+'/.vitest/json/output.json','utf8'));
  const failures = report.testResults.flatMap(r=>r.assertionResults.filter(t=>t.status==='failed'));
  assert.equal(report.numTotalTests,214);
  assert.equal(res.status,failures.length?1:0);
  const detected = failures.some(t=>t.fullName.includes('room tokens live at most 60 s'));
  console.log(label,report.numPassedTests,'passed,', failures.length,'failed, TTL test detected change:',detected);
  if (label==='control') assert.equal(res.status,0);
  else if(!['fractional','strings'].includes(label)) assert(detected);
}
