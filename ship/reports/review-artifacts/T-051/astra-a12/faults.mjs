// Vitest plugin, applied in memory. Run from services/backend, node ../../../../data/astra-a12/faults.mjs
import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const mutations = {
  status: ["auth/close-account","error.status, error.code, false","500, error.code, false","commits nothing"],
  code: ["auth/close-account","error.status, error.code, false",'error.status, "internal", false',"commits nothing"],
  log: ["auth/close-account","false, error.logCode","false","commits nothing"],
  late: ["ready","return good && left() > 0","return good","limit passes while waiting"],
  angles: ["config","!readmePlaceholders.some","!value.includes('<') && !readmePlaceholders.some","good secrets","settings-list"],
  placeholder: ["config","!readmePlaceholders.some","true || !readmePlaceholders.some","refuses a placeholder","settings-list"],
  limit: ["app","UPGRADE_LIMIT_MS = 30_000","UPGRADE_LIMIT_MS = 20_000","ends a permitted sign-in","upgrade"],
};
const fault=process.env.A12_FAULT;
export default {test:{fsModuleCache:false,cache:false},plugins:[{name:"a12-"+fault,enforce:"pre",transform(code,id) {
  const [file,before,after]=mutations[fault];
  if(!id.endsWith("/src/"+file+".ts"))return;
  assert.equal(code.split(before).length,2);
  return 'console.log("A12 loaded '+fault+'");\n'+code.replace(before,after);
}}]};
if(!fault && import.meta.main) {
  assert.equal(process.env.YAARIAN_TEST_DATABASE,"yaarian_astra_a12_test");
  for(const [name,[file,,,pattern,test]] of Object.entries(mutations)){
    const run=spawnSync("../../node_modules/.bin/vitest",["run","--config",import.meta.filename,"--maxWorkers=1","--hookTimeout=15000","src/"+(test||file)+".test.ts","-t",pattern],{env:{...process.env,A12_FAULT:name},encoding:"utf8"});
    const log=run.stdout+run.stderr;
    writeFileSync(new URL(name+".log",import.meta.url),log);
    console.log(name,run.status,log.includes("A12 loaded "+name),log.includes("AssertionError"),log.match(/.*AssertionError.*/)?.[0]);
    if(!log.includes("A12 loaded "+name)) {console.error(log.slice(-1200));break}
  }
}
