import {execFileSync} from "node:child_process";
import assert from "node:assert/strict";
const git = (...args) => execFileSync("git", args, {encoding:"utf8"});
const old="bbbeae36cc975ed6247e65b637e87928dedc0957";
const main="f0f18f8ad6b78cb63d2600a8df03396743235b21";
const head="c4051ccd30d3daf3db9afa534b2b843998bea5ca";
const join=git("rev-parse","a5dc13c69").trim();
const base=git("merge-base",old,main).trim();
assert.equal(git("rev-parse","HEAD").trim(),head);
assert.equal(git("show","-s","--format=%P",join).trim(),old+" "+main);
assert.equal(git("show","-s","--format=%P",head).trim(),join);
const readme="projects/yaarian/infra/server/README.md";
const script="projects/yaarian/scripts/try-front-door.ts";
const diff=(a,b,...args)=>git("diff","-U0",a+"..."+b,"--",...args);
const branches=[diff(base,old),diff(main,join),diff(main,head)];
const paths=d=>d.split("\n").filter(s=>s.startsWith("diff --git"));
assert.deepEqual(paths(branches[0]),paths(branches[1]));
assert.deepEqual(paths(branches[0]),paths(branches[2]));
console.log(base,paths(branches[0]));
const edits=d=>d.split("\n").filter(s=>/^[+-]/.test(s));
assert.deepEqual(edits(branches[0]),edits(branches[1]));
assert.equal(diff(base,old,":(exclude)"+readme),diff(main,join,":(exclude)"+readme));
assert.equal(diff(main,join,":(exclude)"+script),diff(main,head,":(exclude)"+script));
assert.equal(git("diff","--numstat",join,head).trim(),"2\t2\t"+script);
const read=rev=>git("show",rev+":"+readme);
const section=(rev,name)=>read(rev).split("## "+name+"\n")[1].split("\n## ")[0];
const names=["A new version, back, status","The front door"];
const text=read(head);
for(const [i,name] of names.entries()){
  assert.equal(text.split("## "+name+"\n").length,2);
  assert.equal(section(head,name),section([main,old][i],name));
}
assert.deepEqual(text.split("\n").filter(s=>s.startsWith("## ")).slice(0,4),
  ["Start",...names,"When something is wrong"].map(n=>"## "+n));
console.log("All branch edits preserved, both sections exact once in order, two script lines changed.");
