import fs from 'node:fs';
import {execFileSync as exec} from 'node:child_process';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const head='b5934c493ae7d73b30f855bf5b09ca47450214b9';
assert.equal(exec('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),head);
const scratch=resolve('data/f6f-s'), clean=scratch+'/clean', app=clean+'/projects/yaarian';
fs.mkdirSync(clean);
exec('tar',['-xf','-','-C',clean],{input:exec('git',['archive',head,'projects/yaarian'],{maxBuffer:128*1024*1024})});
const mods=resolve('projects/yaarian/node_modules');
fs.mkdirSync(app+'/node_modules/@yaarian',{recursive:true});
for (const name of fs.readdirSync(mods)) {
  if(name==='@yaarian'||(name.startsWith('.') && name!=='.bin')) continue;
  fs.symlinkSync(mods+'/'+name,app+'/node_modules/'+name);
}
fs.symlinkSync('../../packages/shared',app+'/node_modules/@yaarian/shared');
fs.symlinkSync('../../services/backend',app+'/node_modules/@yaarian/backend');
const out=exec('npm',['run','build:shared'],{cwd:app,env:{...process.env,npm_config_cache:scratch+'/npm',TMPDIR:scratch},encoding:'utf8'});
assert(!fs.existsSync(app+'/services/backend/dist'));
fs.writeFileSync(scratch+'/setup.log',head+' archive, linked existing packages excluding caches, Node '+process.version+'\n'+out+'\nbackend dist absent\n');
console.log(out,head,'backend dist absent');
