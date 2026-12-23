// Runs the tool with its REAL execAdb and REAL SIGINT handler against fake-adb.sh. Servers are doubles.
import { join } from "node:path";
import { createDefaultDeps, runPhoneCallTest } from "../../projects/yaarian/scripts/phone-call-test.js";

const dir = process.argv[2]!;
const real = createDefaultDeps();
const okResult = { ok: true, stdout: "", stderr: "", code: 0 };
// In a real run the Metro and backend child handles keep Node alive while it waits for Ctrl-C.
const keepAlive = setInterval(() => {}, 1_000);
const code = await runPhoneCallTest({ mode: "run", proof: "a", apkPath: "/x.apk" }, {
  ...real,
  env: {},
  notePath: join(dir, "phone-call-test.json"),
  resolveAdb: () => join(import.meta.dirname, "fake-adb.sh"),
  execLiveKit: async () => okResult,
  checkPort: async (p) => p === 5432 || p === 6379,
  runWithBackend: async (run) => { await run(new URL("http://127.0.0.1:43210")); },
  startMetro: async () => ({ pid: process.pid, port: 8081, stop: async () => {} }),
  readFileSha256: async () => real.expectedApkSha256,
  fileExists: () => true,
  dropDatabase: async () => {},
});
clearInterval(keepAlive);
console.log(`exit code ${code}`);
