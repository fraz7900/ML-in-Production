import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { stripTypeScriptTypes } from "node:module";
import { loadavg } from "node:os";
const src = "services/backend/src/";
const base = "a047413ee6df01e18464124d84fb4ae6797edd95";
const source = readFileSync(src+"lock-sites.ts","utf8");
const prev = execFileSync("git",["show",base+":projects/yaarian/"+src+"lock-sites.ts"],{encoding:"utf8"});
const expose = "\nexport { stripComments, sqlStatements, stripSqlComments };";
async function reader(text) {
  return import("data:text/javascript;base64,"+Buffer.from(stripTypeScriptTypes(text)).toString("base64"));
}
const old = await reader(prev+expose);
const head = await reader(source+expose+"\nexport { unescaped, unescapedCode, writtenNames, statementReaders };");
const prod = new Map(readdirSync(src,{recursive:true}).filter(s=>s.endsWith(".ts")&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(s)).map(s=>[s,readFileSync(src+s,"utf8")]));
let scans=0,reads=0;
function check(inputs) {
  const before=old.s0Violations(inputs), after=head.s0Violations(inputs);
  assert.deepEqual(after,before);
  scans++;
  return after;
}
const file="talk/routes.ts", good=prod.get(file);
const bad=good.replace(/(  await lockPairKeys.*\n)(  await lockTalkKeys.*\n)/,"$2$1");
assert.notEqual(bad,good);
console.log("Production files",prod.size,loadavg());
for(const text of [good,bad,good,bad,good]){
  prod.set(file,text);
  let result=check(prod);
  console.log(text===good?"clean":"swapped",result.map(v=>[v.rule,v.file,v.line]));
  if(text===good) assert.deepEqual(result,[]);
  else assert(result.some(v=>v.file===file && v.rule.startsWith("S0-13")));
}
const unescapeSQL=s=>s.replace(/\\\r?\n/g,"").replace(/\\[nrtfv]/g," ");
const modes=[[undefined,undefined],[old.stripSqlComments,head.stripSqlComments],[unescapeSQL,head.unescaped],[s=>unescapeSQL(old.stripSqlComments(s)),head.unescapedCode]];
const values=["/*invitations*/"," -- note\\nDELETE FROM account_erasures","'--' ; LOCK TABLE accounts","\\r\\n", "FOR\\tUPDATE","\\\r\nWHERE true","\\\\n","/* */",";"," $1 ", "🧭","",'"reports"'," -- last\nDELETE FROM invitations","/*open","\\'"];
const texts=values.flatMap((s,i)=>values.map((t,j)=>" ".repeat(i)+"/* "+j+" */ await db.query("+String.fromCharCode(96)+"SELECT * FROM accounts "+s+t+String.fromCharCode(96)+"); // skipped()\nawait fn"+i+"(db);"));
for(const text of [...texts,...texts.slice().reverse()]){
  assert.equal(old.stripComments(text),head.stripComments(text));
  assert.deepEqual(head.writtenNames(text),[...text.matchAll(/\b(\w+)\s*\(/g)].map(m=>m[1]));
  for(const [p,q] of modes.reverse()){
    const now=head.sqlStatements(text,q);
    assert.deepEqual(now,old.sqlStatements(text,p));
    for(const item of now) Object.freeze(item);
    Object.freeze(now);
    reads++;
  }
  const same="export async function route(db) {\n await local(db);\n"+text+"\n}";
  for(const target of ["lockAccounts","idle","lockAccounts"]){
    check(new Map([["talk/routes.ts",same],["helper.ts","const local = "+target+";"]]));
  }
}
assert.equal(head.statementReaders.size,4);
console.log({scans,reads,readers:head.statementReaders.size,load:loadavg()});

