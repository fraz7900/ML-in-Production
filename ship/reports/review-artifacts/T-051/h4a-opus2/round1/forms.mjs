// From repository root under flock, Node 24.
import { findMarks } from "../../../projects/yaarian/scripts/server-logs-search.ts";
import assert from "node:assert/strict";
import test from "node:test";
const v = 'mkagentabcdefghijkl';
const forms = {
  raw:v, upper:v.toUpperCase(), url:encodeURIComponent(v),
  urlOctets:Array.from(Buffer.from(v), b=>"%"+b.toString(16)).join(""),
  json:JSON.stringify(v), jsonEscaped:JSON.stringify(v).replace("m","\\u006d"),
  split:v.slice(0,10)+"\n"+v.slice(10),
  prefix:v.slice(0,15),
  hex:Buffer.from(v).toString("hex"),
  bufferJSON:JSON.stringify(Buffer.from(v)),
  rotatedCaseBase64:Buffer.from(v.toUpperCase()).toString("base64"),
};
for (let i=0;i<3;i++) forms["base64"+i]=Buffer.from("x".repeat(i)+v+"suffix").toString("base64");
for (const [label,text] of Object.entries(forms)) {
  test(label,()=>assert.equal(findMarks([{kind:"agent",value:v}],[{container:"backend",text}]).length,1));
}
