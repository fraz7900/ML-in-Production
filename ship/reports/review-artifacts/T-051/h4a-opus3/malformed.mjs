// Run under the lock from repository root. No network, no credentials, no Docker.
// Exercise call() unchanged in a subprocess and inspect its output without echoing it.
import {readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import {spawnSync} from "node:child_process";
import assert from "node:assert/strict";
const proof = readFileSync("projects/yaarian/scripts/try-server-logs.ts","utf8");
const start = proof.indexOf("function call(");
const end = proof.indexOf("const need =",start);
assert(start>0 && end>start);
const child = `
import { EventEmitter } from "node:events";
const port=1, caller="unused", COMMON={"User-Agent":process.argv[1]};
const secrets=[COMMON["User-Agent"]];
const httpRequest=(opts,cb)=>{
  const req=new EventEmitter();
  req.end=()=>setImmediate(()=>{
    const res=new EventEmitter();
    res.statusCode=500;
    cb(res);
    res.emit("data",Buffer.from("{"+opts.headers["User-Agent"]+"}"));
    res.emit("end");
  });
  return req;
};
`+stripTypeScriptTypes(proof.slice(start,end))+`
try {
  await call("GET","/health");
} catch { console.log("caught"); }
finally { console.log("cleanup"); }
`;
const mark = "mkagentabcdefghijkl";
const result = spawnSync(process.execPath,["--input-type=module","-e",child,mark],{encoding:"utf8"});
const printed = result.stderr.includes(mark);
const cleanup = result.stdout.includes("cleanup");
console.log({exit:result.status,syntaxError:result.stderr.includes("SyntaxError"),printed,cleanup});
assert(!printed && cleanup);
