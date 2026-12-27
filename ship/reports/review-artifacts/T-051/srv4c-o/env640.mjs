// F-T-051-640: case 1 adds every name an object inherits, plus a plain one; case 2 lists which are still there. Runs a copy, old and new line.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = fileURLToPath(new URL("./", import.meta.url));
const yaarian = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const scripts = pathToFileURL(`${yaarian}scripts/`).href;
const source = readFileSync(`${yaarian}scripts/phone-test-gaps.test.ts`, "utf8");
mkdirSync(`${here}logs`, { recursive: true });
mkdirSync(`${here}tmp`, { recursive: true });

function once(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`place not found once: ${from}`);
  return text.replace(from, () => to);
}
const names = '[...Object.getOwnPropertyNames(Object.prototype), "SRV4C_PLAIN"]';
const FIRST = 'it("waits for a start whose parent was killed, says so, and only then looks", async () => {\n';
const SECOND = 'it("is never done while the start outlasts the wait, and Ctrl-C ends the wait", async () => {\n';

function variant(name, { plant, old }) {
  let text = source.replaceAll(' from "./', ` from "${scripts}`).replaceAll('new URL("./', `new URL("${scripts}`);
  if (old) text = once(text, "!Object.hasOwn(savedEnv, key)", "!(key in savedEnv)");
  if (plant) {
    text = once(text, FIRST, `${FIRST}    for (const n of ${names}) Object.defineProperty(process.env, n, { value: "planted", writable: true, enumerable: true, configurable: true });\n`
      + "    process.stdout.write(`PLANTED ${Object.keys(process.env).filter((k) => process.env[k] === \"planted\").length}\\n`);\n");
    text = once(text, SECOND, `${SECOND}    process.stdout.write(\`LEFT \${JSON.stringify(Object.keys(process.env).filter((k) => process.env[k] === "planted"))}\\n\`);\n`);
  }
  const file = `${here}env640-${name}.mts`;
  writeFileSync(file, text);
  const run = spawnSync(`${yaarian}node_modules/.bin/tsx`, [file],
    { cwd: yaarian, encoding: "utf8", timeout: 110_000, env: { ...process.env, TMPDIR: `${here}tmp` } });
  const out = run.stdout + run.stderr;
  writeFileSync(`${here}logs/env640-${name}.log`, out);
  console.log(`## ${name} exit=${run.status}`);
  console.log(out.split("\n").filter((line) => /PLANTED|LEFT|✖|ℹ (?:tests|pass|fail) |Error/.test(line)).slice(0, 12).join("\n"));
}
variant("clean", {});
variant("new-planted", { plant: true });
variant("old-planted", { plant: true, old: true });
