// One process of the command, with its real adb runner, guard, note and signals; servers are stand-ins.
import { register } from "../../projects/yaarian/node_modules/tsx/dist/esm/api/index.mjs";
register();
const { runPhoneCallTest, createDefaultDeps } = await import("../../projects/yaarian/scripts/phone-call-test.ts");
const deps = {
  ...createDefaultDeps(),
  env: {},
  notePath: process.env.FAKE_NOTE,
  resolveAdb: () => process.env.FAKE_ADB,
  execLiveKit: async () => ({ ok: true, stdout: "", stderr: "", code: 0 }),
  checkPort: async (port) => port !== 8081,
  runWithBackend: async (cb) => cb(new URL("http://127.0.0.1:41000")),
  startMetro: async () => ({ pid: 999_999_999, port: 8081, stop: async () => {} }),
  fileExists: () => true,
  readFileSha256: async () => "hash",
  expectedApkSha256: "hash",
  dropDatabase: async () => {},
};
const keep = setInterval(() => {}, 1000);
const code = await runPhoneCallTest(process.argv[2] === "stop" ? { mode: "stop" } : { mode: "run", proof: "b", apkPath: "a.apk" }, deps);
clearInterval(keep);
process.exitCode = code;
