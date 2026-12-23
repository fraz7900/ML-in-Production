// B2: the assertion of phone-call-test.test.ts:821 alone (fixed port 18081, a Metro that ends at once), repeated.
// Start it once alone and once in two copies side by side. No Metro is started: a script that ends with 1.
//   node --import .../tsx/dist/loader.mjs data/s4-4e-opus-r1/port.mts <name> <repeats>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const { startMetroProcess } = await import(join(import.meta.dirname, "../../projects/yaarian/scripts/phone-test-servers.ts"));
const [name = "a", repeats = "100"] = process.argv.slice(2);
const dir = join(import.meta.dirname, "work", `port-${name}`);
mkdirSync(dir, { recursive: true });
const metroBin = join(dir, "metro.cjs");
writeFileSync(metroBin, "#!/usr/bin/env node\nprocess.exit(1);\n", { mode: 0o755 });
let accepted = 0;
for (let i = 0; i < Number(repeats); i++) {
  try { await startMetroProcess(18081, { metroBin, logPath: join(dir, "metro.log"), readyTimeoutMs: 2_000 }); accepted++; } catch { /* expected */ }
}
console.log(`${name}: ${accepted} of ${repeats} times a Metro that was dead counted as started (the test would be red)`);
