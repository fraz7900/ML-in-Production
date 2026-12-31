// The whole try-out with the HTTP/2 answer of /v1/catalog cut by the stand-in, in COPIES of the scripts and the front
// door under data/h3b-review4/copies/<name>/; the tracked files are only read. After h3b-opus3/faults.mjs. The copies
// leave out the slow limits and shorten the 70 s of silence. `cut-head`: this head's script, must be FAIL.
// `cut-line-undone`: the control, the same with the repaired line as it was before, is blind (all checks ok).
// Usage: node data/h3b-review4/faults.mjs <name>...
import { spawn } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const REAL = at("../../projects/yaarian/");
const put = (from, to) => (text) => {
  if (text.split(from).length !== 2) throw new Error(`not found once: ${from}`);
  return text.replace(from, () => to);
};
const FAST = [put("    await limits();\n", ""), put("await sleep(70_000);", "await sleep(1_000);")];
const CUT = put('    response.end(\'{"stand":"in"}\');\n',
  '    if (url === "/v1/catalog") { response.write(\'{"stand":\'); setTimeout(() => socket.destroy(), 200); return; }\n'
  + '    response.end(\'{"stand":"in"}\');\n');
const UNDO = put("{ headers = {}; faults.push(what);", "{ faults.push(what);");
const faults = { "cut-head": [CUT], "cut-line-undone": [CUT, UNDO] };

function copy(name) {
  const root = at(`./copies/${name}/projects/yaarian/`);
  mkdirSync(`${root}scripts`, { recursive: true });
  cpSync(`${REAL}infra/server`, `${root}infra/server`, { recursive: true });
  for (const file of ["package.json", "scripts/server-set.ts", "scripts/server-logs-search.ts"]) cpSync(REAL + file, root + file);
  writeFileSync(`${root}scripts/try-front-door.ts`,
    [...FAST, ...faults[name]].reduce((text, one) => one(text), readFileSync(`${REAL}scripts/try-front-door.ts`, "utf8")));
  return `${root}scripts/try-front-door.ts`;
}
const run = (name) => new Promise((resolve) => {
  const child = spawn("npx", ["--no-install", "tsx", copy(name), "yaarian-backend:t051-h9a"], { cwd: REAL });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => {
    console.log(`######## ${name}: exit ${code}\n${out}`);
    resolve();
  });
});
for (const name of process.argv.slice(2)) await run(name);
