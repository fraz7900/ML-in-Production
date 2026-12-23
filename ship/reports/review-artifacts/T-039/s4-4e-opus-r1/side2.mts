// B2: the real, unchanged phone-call-test.test.ts in two copies side by side, for about 75 s. Prints every red test.
import { spawn } from "node:child_process";
import { join } from "node:path";
const yaarian = join(import.meta.dirname, "two/a"); const second = join(import.meta.dirname, "two/b");
const began = performance.now();
const counts = { runs: 0, red: 0 };
async function worker(name: string) { const root = name === "left" ? yaarian : second;
  while (performance.now() - began < 50_000) {
    const child = spawn(join(root, "node_modules/.bin/tsx"), ["--test", "--test-reporter=tap", join(root, "scripts/phone-call-test.test.ts")], { cwd: root, stdio: ["ignore", "pipe", "pipe"], timeout: 30_000 });
    let out = ""; child.stdout.on("data", (c) => { out += c; }); child.stderr.on("data", (c) => { out += c; });
    const code = await new Promise((r) => child.once("close", r));
    counts.runs++;
    if (code !== 0) { counts.red++; const at = out.search(/^ +not ok/m); console.log(`${name} red: ${out.slice(at, at + 700)}`); }
  }
}
await Promise.all([worker("left"), worker("right")]);
console.log(JSON.stringify(counts));
