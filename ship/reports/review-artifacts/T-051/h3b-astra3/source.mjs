// From worktree root. Use production assertions verbatim, changing only their I/O.
import {readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {stripTypeScriptTypes} from "node:module";
import assert from "node:assert/strict";

const file = "projects/yaarian/scripts/try-front-door.ts";
const versions = {
  head: readFileSync(file, "utf8"),
  old: execFileSync("git", ["show", "61ede16aaebfd54c7909e9c1c617d9d6b509157d:" + file], {encoding:"utf8"})
};
export function part(from, to, version="head") {
  const source = versions[version];
  const a = source.indexOf(from), b = source.indexOf(to, a);
  assert(a >= 0 && b > a, from);
  return stripTypeScriptTypes(source.slice(a,b));
}
export async function run(label, code, inputs) {
  const results = [];
  const scope = {...inputs, sleep:async()=>{}, check:async(name,fn)=>{
    const [ok,detail] = await fn();
    console.log(label, ok ? "ok" : "FAIL", name, detail);
    results.push(ok);
  }};
  const AsyncFunction = Object.getPrototypeOf(async function(){}).constructor;
  await new AsyncFunction(...Object.keys(scope),code)(...Object.values(scope));
  return results;
}
