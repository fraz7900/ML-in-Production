// One real process of the command with its real adb runner, lock, note and signals. Servers are stand-ins, adb is fake-adb.mjs.
import { createDefaultDeps } from "../../projects/yaarian/scripts/phone-call-test-deps.js";
import { runPhoneCallTest } from "../../projects/yaarian/scripts/phone-call-test.js";

const env = process.env;
if (!env.FAKE_LOCK || !env.FAKE_NOTE || !env.FAKE_ADB) throw new Error("own lock, note and adb are needed");
const deps = {
  ...createDefaultDeps({ notePath: env.FAKE_NOTE, expectedApkSha256: "hash", adbCallTimeoutMs: 3_000 }),
  env: {},
  readProcessStartTime: (pid: number) => pid === process.pid ? '1' : null, processExists: () => false, killProcess: () => false,
  lockName: env.FAKE_LOCK,
  adbWaitMs: 4_000,
  metroLogPath: `${env.FAKE_STATE}/metro.log`,
  resolveAdb: () => env.FAKE_ADB!,
  execLiveKit: async () => ({ ok: true, stdout: "", stderr: "", code: 0 }),
  checkPort: async (port: number) => port !== 8081,
  runWithBackend: async (cb: (base: URL) => Promise<void>) => cb(new URL("http://127.0.0.1:45971")),
  startMetro: async () => ({ pid: 999_999_999, port: 8081, stop: async () => {} }),
  fileExists: () => true,
  readFileSha256: async () => "hash",
  dropDatabase: async () => {},
};
require("node:fs").appendFileSync(env.FAKE_STATE+"/children",process.pid+"\n");
const keep = setInterval(() => {}, 1000);
void runPhoneCallTest(process.argv[2] === "stop" ? { mode: "stop" } : { mode: "run", proof: "b", apkPath: "a.apk" }, deps).then((code) => {
  clearInterval(keep);
  process.exitCode = code;
});
