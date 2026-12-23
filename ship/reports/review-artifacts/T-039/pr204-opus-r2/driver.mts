// argv: <state dir> run|stop
import { runPhoneCallTest } from "../../projects/yaarian/scripts/phone-call-test.js";
import { worldDeps } from "./world.mjs";

const [state, mode] = process.argv.slice(2);
const code = await runPhoneCallTest(
  mode === "stop" ? { mode: "stop" } : { mode: "run", proof: "b", apkPath: "/x.apk" },
  worldDeps(state!),
);
console.log(`exit code ${code}`);
process.exitCode = code;
