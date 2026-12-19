// Run after mutants.mjs, from scratch projects/yaarian with 113d480 shared src extracted in baseline/src.
// node --import tsx <script>
import { cpSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
const extra = `
it("rejects fractional seconds and numeric strings in room claims", () => {
  const claims = valid.find(([n]) => n === "RoomParticipantClaims")![2];
  for (const ttlSeconds of [1.5, "60", NaN]) {
    expect(RoomParticipantClaims.safeParse({ ...claims, ttlSeconds }).success).toBe(false);
  }
});
`;
function suite(cwd, total, failed) {
  const res = spawnSync(resolve('node_modules/.bin/vitest'),['run','src/contracts.test.ts','--reporter=json'],{cwd});
  const report = JSON.parse(readFileSync(cwd+'/.vitest/json/output.json','utf8'));
  assert.equal(report.numTotalTests,total);
  assert.equal(report.numFailedTests,failed);
  assert.equal(res.status,failed);
  if (failed) assert(report.testResults.some(r=>r.assertionResults.some(t=>t.status==='failed' && t.title.startsWith('rejects fractional seconds'))));
  console.log(cwd, total,'tests,',failed,'failures');
}
for (const label of ['control','fractional','strings']) {
  const cwd = 'types-'+label;
  mkdirSync(cwd);
  cpSync('probe-'+label+'/src',cwd+'/src',{recursive:true});
  const path = cwd+'/src/contracts.test.ts';
  writeFileSync(path,readFileSync(path,'utf8')+extra);
  suite(cwd,215,Number(label!=='control'));
  const base = 'base-'+label;
  mkdirSync(base);
  cpSync('baseline/src',base+'/src',{recursive:true});
  const file = base+'/src/calls.ts';
  const src = readFileSync(file,'utf8');
  const replacement = {control:'z.int()',fractional:'z.number()',strings:'z.coerce.number().int()'}[label];
  assert(src.includes('ttlSeconds: z.int()'));
  writeFileSync(file,src.replace('ttlSeconds: z.int()', 'ttlSeconds: '+replacement));
  suite(base,213,0);
}
