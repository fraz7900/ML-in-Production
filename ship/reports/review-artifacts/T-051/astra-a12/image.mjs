// From projects/yaarian, node ../../data/astra-a12/image.mjs
import {readFileSync, writeFileSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {stripTypeScriptTypes} from 'node:module';
import assert from 'node:assert/strict';
const path = "scripts/check-image.ts";
const source = readFileSync(path,'utf8').replaceAll("import.meta.url", JSON.stringify(pathToFileURL(path).href));
const older = execFileSync("git",["rev-parse","5973c66e"],{encoding:'utf8'}).trim();
const self = 'const image = process.argv[2];';
const start = source.indexOf('  const docker =');
const end = source.indexOf('  // One short-lived');
assert(start>0 && end>start);
const stub = `
  const fakeLock = JSON.parse(readFileSync(new URL("../package-lock.json", "${pathToFileURL(path)}"), "utf8")).packages;
  const packages = runtimePackages(fakeLock);
  const docker = (...args: string[]) => {
    if(args.includes("find")) return [...packages.map(p=>"/app/"+p),...ENTRIES.map(p=>"/app/services/backend/"+p.replace("src/","dist/").replace(".ts",".js"))].join("\\n");
    if(args.includes("{{.Size}}")) return "1";
    if(args.includes("inspect")) return JSON.stringify({Labels:{"org.opencontainers.image.revision":"${older}"},Env:["YAARIAN_COMMIT=${older}"]});
    if(args.some(x=>x.includes("readdirSync"))) {
      console.log("STUB migrations of checkout, image label ${older}");
      return JSON.stringify(committedMigrations("unknown"));
    }
    return JSON.stringify(Object.fromEntries(packages.map(p=>[p,fakeLock[p]?.version])));
  };
`;
const base=source.slice(0,start)+stub+source.slice(end);
assert(!base.includes('execFileSync("docker"'));
for(const [name,from,to] of [
  ["control",self,self],
  ["alwaysCheckout",'if (commit === "unknown")','if (true)'],
  ["miswired",'committedMigrations(label), applied','committedMigrations("unknown"), applied'],
  ["fullHash",'if (commit === "unknown")','if (commit.length === 40 || commit === "unknown")']
]){
  assert.equal(base.split(from).length,2);
  const code=base.replace(from,to).replace(self,'console.log("SELF_CHECK_FINISHED"); '+self);
  const out=new URL(name+".mjs",import.meta.url);
  writeFileSync(out,stripTypeScriptTypes('console.log("LOADED '+name+'");\n'+code,{mode:'transform'}));
  const run=spawnSync(process.execPath,[out.pathname,"fixture"],{encoding:'utf8'});
  writeFileSync(new URL(name+'.log',import.meta.url),run.stdout+run.stderr);
  assert(run.stdout.includes("LOADED "+name));
  console.log(name,run.status,run.stdout.includes("SELF_CHECK_FINISHED"),run.stdout.includes("STUB"),run.stderr.includes("038_account_erasures.sql: only in the image"));
}
