// T-056 J3 fix 1: planted faults, put in while the source loads. FAULT names them, commas join; OLD=1 swaps the tests for
// those of the reviewed head. Each text must stand exactly once, and a line LOADED proves that it was put in.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const HEAD = "aae1364063278f1a36887f09bdbc394c5b1e142c";
const R = "/src/files/receive.ts", G = "/src/files/give.ts", APP = "/src/app.ts", LIMITS = "/src/limits.ts";
const T = "/src/files/receive.test.ts", H = "/src/files/test-receive.ts";
const OLD_FILES = [T, H, "/src/files-switch.test.ts"];
const SIGN = "() => requestSession(preAuth, request)";
const LOOK = `await still(admit(reply, ${SIGN}));`;
const delay = (ms) => `await new Promise((go) => setTimeout(go, ${ms}));`;
const slow = (ms) => [[R, SIGN, `async () => { ${delay(ms)} return requestSession(preAuth, request); }`]];
const NO_LOOK = [R, LOOK, `await admit(reply, ${SIGN});`];
const split = (ms) => [
  [R, "} while (performance.now() - hint.at >= times.sumMs);",
    "} while (performance.now() - hint.at >= times.sumMs && (sum = undefined, true));"],
  [R, "[owner, kind.name, key]));\n",
    `[owner, kind.name, key]).then(async (row) => { if ((globalThis.keys = (globalThis.keys ?? 0) + 1) === 2) { ${delay(ms)} } return row; }));\n`],
];
const WINDOW = "const WINDOW_SECONDS: Partial<Record<keyof typeof LIMITS, number>> = { ";
const windowOf = (s) => [[LIMITS, "fileQuestions: 3_600, filesStranger", `uploads: ${s}, fileQuestions: 3_600, filesStranger`]];
const count = (rule) => [[R, 'await still(rate.check("uploads", owner));',
  `await still(rate.check("uploads", owner)); await still(rate.check("${rule}", owner));`]];
const canRead = [APP, "{ files: pools.files, admit, kinds: fileKinds }",
  '{ files: pools.files, admit, kinds: fileKinds.map((k) => ({ ...k, read: () => "true" })) }'];
// Bytes of the file that can be seen in any output.
const marked = [T, "body = randomBytes(1_000)", 'body = Buffer.alloc(1_000, "J3_PROBE_")'];

const FAULTS = {
  none: [],
  slow900: slow(900),
  slow1500: slow(1_500),
  // 712: the one test 200 times.
  many: [[T, 'is cut after the first seconds", async () => {', 'is cut after the first seconds", { repeats: 199 }, async () => {']],
  // 721.
  window10: windowOf(10),
  window30: windowOf(30),
  window3600: windowOf(3_600),
  // 722.
  wrong404: [canRead, marked, [G, "return reply.headers(HEADERS)",
    'if (row.quota !== "own") reply.code(404); return reply.headers(HEADERS)']],
  // 723: the second connection is not got.
  partialOld: [[H, "() => pool.connect()", '(_, i) => i === 0 ? pool.connect() : new Promise((_, no) => setTimeout(() => no(new Error("probe checkout")), 150))']],
  partialNew: [[H, "() => pool.connect().then(", '(_, i) => (i === 0 ? pool.connect() : new Promise((_, no) => setTimeout(() => no(new Error("probe checkout")), 150))).then(']],
  // 720.
  split: split(1_400),
  later: split(2_400),
  // 725: a test breaks while its save is held.
  brkSave: [[T, "await reach(reached.opened);\n    to.leave();", 'await reach(reached.opened); throw new Error("probe save");'],
    [T, "await reach(reached.opened);\n    expect(await to.closed", 'await reach(reached.opened); throw new Error("probe total"); expect(await to.closed']],
  // The faults of j3-build/table.md.
  f660: [NO_LOOK, [R, "closeAfter(request, reply, times.cutMs);", "closeAfter(request, reply, 35);"]],
  f661: [[R, LOOK, `await admit(reply, async () => { const s = await requestSession(preAuth, request); ${delay(420)} return s; });`]],
  asQuestion: count("fileQuestions"),
  noKind: [[APP, "if (pools.files && fileKinds.length > 0) {", "if (pools.files) {"]],
  readTrue: [canRead],
  breakWhileHeld: [
    [T, "    first!();\n", '    throw new Error("planted");\n'],
    [T, "      busy.forEach((release) => release());\n      await pause(400);", '      throw new Error("planted");'],
    [T, "      await refused; // the time of the stage is over\n", '      if (wait === "sign-in") throw new Error("planted");\n      await refused;\n']],
};

const names = (process.env.FAULT ?? "none").split(",");
const edits = names.flatMap((name) => {
  if (!FAULTS[name]) throw new Error(`unknown fault ${name}`);
  return FAULTS[name].map((edit) => [name, ...edit]);
});

export default {
  root,
  server: { fs: { strict: false } },
  test: { testTimeout: 15_000, hookTimeout: 15_000 },
  plugins: [{
    name: "fault", enforce: "pre",
    transform(source, id) {
      let code = source;
      if (process.env.OLD === "1") {
        const old = OLD_FILES.find((file) => id.endsWith(file));
        if (old) {
          code = execFileSync("git", ["show", `${HEAD}:projects/yaarian/services/backend${old}`], { cwd: root }).toString();
          console.log(`LOADED old ${old}`);
        }
      }
      for (const [name, file, from, to] of edits) {
        if (!id.endsWith(file)) continue;
        if (code.split(from).length !== 2) throw new Error(`not exactly once in ${file}: ${from}`);
        code = code.replace(from, () => to);
        console.log(`LOADED ${name} ${file}`);
      }
      return code === source ? undefined : code;
    },
  }],
};
