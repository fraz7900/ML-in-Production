// From projects/yaarian after npm run build:shared, run node /path/to/astra-smoke.mjs
import {mkdtempSync, readFileSync, writeFileSync} from "node:fs";
import {spawnSync} from "node:child_process";
import {fileURLToPath,pathToFileURL} from "node:url";
import assert from "node:assert/strict";
const dir = mkdtempSync(fileURLToPath(new URL("astra-smoke-", import.meta.url)));
const root = pathToFileURL(process.cwd()+"/");
const text = readFileSync("scripts/e2e-smoke.ts","utf8")
  .replace('"@yaarian/shared"', JSON.stringify(new URL("packages/shared/dist/index.js",root).href))
  .replaceAll('"./e2e-', '"'+root.href+'scripts/e2e-').replaceAll('.js";\n', '.js";\n')
  .replace('e2e-client.js','e2e-client.ts').replace('e2e-token.js','e2e-token.ts');
const cases = [
  ["control",text,0,/offline fixtures/],
  ["event",text.replace('v: 1,','v: 2,'),1,/strict schema/],
  ["token",text.replace('roomJoin: true','roomJoin: false'),1,/strict schema/],
  ["privacy",text.replace('"::1"','"example"'),1,/IP literal/],
];
for (const [name,src,want,match] of cases) {
  const file=dir+"/"+name+".mts";
  writeFileSync(file,src);
  const {status,stdout,stderr}=spawnSync(process.execPath,["--import","tsx",file],{encoding:"utf8",env:{PATH:process.env.PATH}});
  const output=stdout+stderr;
  const credential=/yr1_[\w-]{43,}|eyJ[\w-]+\.[\w-]+\.[\w-]+/.test(output);
  console.log(name, "exit",status,"expected message",match.test(output),"credential printed",credential);
  assert(!credential && status===want && match.test(output));
}
