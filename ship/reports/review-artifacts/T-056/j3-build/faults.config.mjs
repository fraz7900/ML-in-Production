// T-056 J3 planted faults, put in while the source loads. FAULT names one; OLD=1 swaps the tests for those of the base.
// Each text must stand exactly once, and a line LOADED proves that it was put in.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const BASE = "5a202b0824e603265054e8d1353e1a7cdbbca4d6";
const R = "/src/files/receive.ts", APP = "/src/app.ts", LIMITS = "/src/limits.ts";
const OLD_FILES = ["/src/files/receive.test.ts", "/src/files/test-receive.ts", "/src/files-switch.test.ts"];
const THUNK = "() => requestSession(preAuth, request)";
const slow = (ms) => [[R, THUNK, `() => new Promise((go) => setTimeout(go, ${ms})).then(() => requestSession(preAuth, request))`]];
const NO_LOOK = [R, "await still(admit(reply, () => requestSession(preAuth, request)));",
  "await admit(reply, () => requestSession(preAuth, request));"];

const FAULTS = {
  none: [],
  // 651: tests that break while they hold connections or a gate.
  f651_breakWhileHeld: [
    ["/src/files/receive.test.ts", "    first!();\n", "    throw new Error(\"planted\");\n"],
    ["/src/files/receive.test.ts", "      busy.forEach((release) => release());\n      await pause(400);", "      throw new Error(\"planted\");"],
    ["/src/files/receive.test.ts", "      await refused; // the time of the stage is over\n", "      if (wait === \"sign-in\") throw new Error(\"planted\");\n      await refused;\n"],
  ],
  slow900: slow(900),
  slow1500: slow(1_500),
  // 660: an early cut, and the look after the sign-in taken out.
  f660_earlyCut: [NO_LOOK, [R, "closeAfter(request, reply, times.cutMs);", "closeAfter(request, reply, 35);"]],
  // 661: the sign-in ends 420 ms after its look-up, and the look after it is taken out.
  f661_slowResume: [[R, "await still(admit(reply, () => requestSession(preAuth, request)));",
    "await admit(reply, async () => { const s = await requestSession(preAuth, request); await new Promise((go) => setTimeout(go, 420)); return s; });"]],
  // 662: each waiter asks its own sum anew, and the second key answer comes late.
  f662_splitLateKey: [
    [R, "} while (performance.now() - hint.at >= times.sumMs);",
      "} while (performance.now() - hint.at >= times.sumMs && (sum = undefined, true));"],
    [R, "[owner, kind.name, key]));\n", "[owner, kind.name, key]).then(async (row) => { if ((globalThis.keys = (globalThis.keys ?? 0) + 1) === 2) await new Promise((go) => setTimeout(go, 1_400)); return row; }));\n"]],
  // 671.
  f671_uploadsInTheHour: [[LIMITS, "fileQuestions: 3_600, filesStranger", "uploads: 3_600, fileQuestions: 3_600, filesStranger"]],
  f671_uploadCountsAsQuestion: [[R, 'await still(rate.check("uploads", owner));',
    'await still(rate.check("uploads", owner)); await still(rate.check("fileQuestions", owner));']],
  f671_receiverWithoutAKind: [[APP, "if (pools.files && fileKinds.length > 0) {", "if (pools.files) {"]],
  // 680: everyone may read every file.
  f680_readIsTrue: [[APP, "{ files: pools.files, admit, kinds: fileKinds }",
    '{ files: pools.files, admit, kinds: fileKinds.map((k) => ({ ...k, read: () => "true" })) }']],
};

const name = process.env.FAULT ?? "none";
const edits = FAULTS[name];
if (!edits) throw new Error("unknown fault");

export default {
  root,
  server: { fs: { strict: false } },
  test: { testTimeout: 15_000, hookTimeout: 40_000 },
  plugins: [{
    name: "fault", enforce: "pre",
    transform(source, id) {
      let code = source;
      if (process.env.OLD === "1") {
        const old = OLD_FILES.find((file) => id.endsWith(file));
        if (old) {
          code = execFileSync("git", ["show", `${BASE}:projects/yaarian/services/backend${old}`], { cwd: root }).toString();
          console.log(`LOADED old ${old}`);
        }
      }
      const mine = edits.filter(([file]) => id.endsWith(file));
      for (const [file, from, to] of mine) {
        if (code.split(from).length !== 2) throw new Error(`not exactly once in ${file}: ${from}`);
        code = code.replace(from, () => to);
        console.log(`LOADED ${name} ${file}`);
      }
      return code === source ? undefined : code;
    },
  }],
};
