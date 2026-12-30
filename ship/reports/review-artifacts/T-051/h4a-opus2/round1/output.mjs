// Node 24, from repository root. Exercise the real check, line, hide, mark and refusedLogin.
// Simulate an exec failure that includes the failing argv in its diagnostic.
// No database is contacted and no real setting is used.
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import assert from "node:assert/strict";
const proof=readFileSync("projects/yaarian/scripts/try-server-logs.ts","utf8");
const common=readFileSync("projects/yaarian/scripts/server-set.ts","utf8");
function section(src,a,b) {
  const i=src.indexOf(a), j=src.indexOf(b,i+1);
  assert(i>=0 && j>i);
  return src.slice(i,j).replaceAll("export ","");
}
const src=[
  "const secrets:string[]=[]; let failed=0; const stopping=false;",
  section(common,"export const hide","// Only what docker"),
  section(common,"export async function check","export const lastWords"),
  section(proof,"const marks:","// Letters only"),
  section(proof,"async function refusedLogin","type Written"),
  'await check("a wrong database password",refusedLogin); return marks[0].value;'
].join("\n");
const AsyncFunction=(async()=>{}).constructor;
const run=new AsyncFunction("inside","console","word",stripTypeScriptTypes("async function probe(){\n"+src+"\n}").split("{").slice(1).join("{").trim().slice(0,-1));
let output="", echoed=false;
const token="mkpasssampleonly";
const value=await run(async (_service,[cmd,...args])=>{
  const diagnostic="exec failed: "+[cmd,...args].join(" ");
  echoed=diagnostic.includes(token);
  if (process.argv[2]==="throw") throw new Error(diagnostic);
  return {code:1,out:diagnostic};
},{log:s=>{output+=s}},()=>token);
console.log({echoed,failed:output.startsWith("FAIL"),printedMark:output.includes(value)});
assert(!output.includes(value));
