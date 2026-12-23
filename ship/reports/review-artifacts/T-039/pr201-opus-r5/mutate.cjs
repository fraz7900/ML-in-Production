// Broken copies. "new" = source and tests at 3e6ac79e, "old" = source and tests at 05a5e06c. Two private app copies.
const fs = require("node:fs");
const path = require("node:path");
const { execFile, execFileSync } = require("node:child_process");
const real = path.resolve(__dirname, "../../projects/yaarian");
const jest = path.join(real, "node_modules/jest/bin/jest.js");
const HEADS = { new: "3e6ac79e", old: "05a5e06c" };
const TESTS = ["nativeBridges", "androidCapture"];
const show = (rev, file) => execFileSync("git", ["show", `${rev}:projects/yaarian/apps/mobile/${file}`], { cwd: real, encoding: "utf8" });

function setup(name) {
  const root = path.join(__dirname, name);
  const app = path.join(root, "apps/mobile");
  fs.mkdirSync(path.join(app, "__tests__"), { recursive: true });
  const link = (from, to) => fs.existsSync(to) || fs.symlinkSync(from, to);
  link(path.join(real, "node_modules"), path.join(root, "node_modules"));
  link(path.join(real, "apps/mobile/node_modules"), path.join(app, "node_modules"));
  for (const item of ["src", "test-support", "package.json", "tsconfig.json"])
    fs.cpSync(path.join(real, "apps/mobile", item), path.join(app, item), { recursive: true });
  const src = {};
  for (const f of ["nativeBridges", "androidCapture"]) {
    src[`${f}.ts`] = show(HEADS[name], `src/calls/${f}.ts`);
    fs.writeFileSync(path.join(app, "src/calls", `${f}.ts`), src[`${f}.ts`]);
    fs.writeFileSync(path.join(app, "__tests__", `${f}.test.ts`), show(HEADS[name], `__tests__/${f}.test.ts`));
  }
  if (name === "new")
    for (const p of fs.readdirSync(path.join(__dirname, "probes"))) fs.copyFileSync(path.join(__dirname, "probes", p), path.join(app, "__tests__", p));
  return { app, src };
}

const N = "nativeBridges.ts";
const C = "androidCapture.ts";
const G = "loadGated(() => ";
const lk = '(require("@livekit/react-native") as typeof import("@livekit/react-native")).AudioSession)';
// ENV stands for BUILD_APP_ENV (new) or process.env.EXPO_PUBLIC_APP_ENV (old).
const M = [
  ["R1 541 undone: gate reads the variable live", N, (s) => s.split("BUILD_APP_ENV").join("process.env.EXPO_PUBLIC_APP_ENV").replace("const process.env.EXPO_PUBLIC_APP_ENV = process.env.EXPO_PUBLIC_APP_ENV;\n", "")],
  ["R2 only the missing-check reads live", N, [["  if (!BUILD_APP_ENV) return false;", "  if (!process.env.EXPO_PUBLIC_APP_ENV) return false;"]]],
  ["R3 only the resolve reads live", N, [["resolveAppEnvironment(BUILD_APP_ENV, __DEV__)", "resolveAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV, __DEV__)"]]],
  ["R4 542 undone: stop before detach", C, [["        releaseStream(stream); // F-T-039-542: detach before stopping tracks so Android never logs a missing track id\n        stopAll(tracks);", "        stopAll(tracks);\n        releaseStream(stream);"]]],
  ["R5 refused tracks not stopped", C, [["        stopAll(tracks);\n", ""]]],
  ["R6 refused stream not released", C, [["        releaseStream(stream); // F-T-039-542: detach before stopping tracks so Android never logs a missing track id\n", ""]]],
  ["R7 refused stream released with its tracks", C, [["        releaseStream(stream); // F-T-039-542: detach before stopping tracks so Android never logs a missing track id\n", "        stream.release?.();\n"]]],
  ["G1 no __DEV__ check", N, [["  if (__DEV__ !== true) return false;\n", ""]]],
  ["G2 missing env allowed", N, [["  if (!ENV) return false;\n", ""]]],
  ["G3 any environment", N, [["environment === null || !allowsLoopback(environment)", "environment === null"]]],
  ["G4 unknown env passes", N, [["environment === null || !allowsLoopback(environment)", "environment !== null && !allowsLoopback(environment)"]]],
  ["G5 any platform", N, [['return readPlatformOs() === "android";', "return true;"]]],
  ["G6 factory does not ask", N, [["  if (!androidDevBridgesAllowed()) return createUnavailableNative(parts);\n", ""]]],
  ["G6b refused caller gets the real queue", N, [["  if (!androidDevBridgesAllowed()) return createUnavailableNative(parts);", "  if (!androidDevBridgesAllowed()) return { ...createUnavailableNative(parts), audio: devAudioQueue() };"]]],
  ["G7 loader does not ask", N, [["  if (!androidDevBridgesAllowed()) throw new Error(UNAVAILABLE);\n", ""]]],
  ...["configureAudio(config)", "startAudioSession()", "stopAudioSession()", "getAudioOutputs()", "selectAudioOutput(deviceId)"].map((call, i) => [
    `G8.${i} ${call} ungated`, N, [[`${G}${lk}.${call}`, `(${lk.slice(0, -1)}).${call}`]],
  ]),
  ["G9 permission ungated", N, [['loadGated(() => require("react-native") as typeof import("react-native"))', '(require("react-native") as typeof import("react-native"))']]],
  ["G10 getUserMedia ungated", N, [['loadGated(() => require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc"))', '(require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc"))']]],
  ["G11 a new queue each time", N, [["if (sharedAndroidAudioQueue === null) {", "if (true) {"]]],
  ["G12 gate answer cached once true", N, [["function androidDevBridgesAllowed(): boolean {\n", "let opened = false;\nfunction androidDevBridgesAllowed(): boolean {\n  if (opened) return true;\n  opened = gate();\n  return opened;\n}\nfunction gate(): boolean {\n"]]],
  ["H1 getUserMedia asks only for the platform", N, [['const { mediaDevices } = loadGated(() => require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc"));', 'if (readPlatformOs() !== "android") throw new Error(UNAVAILABLE);\n    const { mediaDevices } = require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc");']]],
  ["H2 audio asks only for the platform", N, [["  if (!androidDevBridgesAllowed()) throw new Error(UNAVAILABLE);", "  if (String(load).includes('AudioSession') ? readPlatformOs() !== 'android' : !androidDevBridgesAllowed()) throw new Error(UNAVAILABLE);"]]],
  ["H3 no use of __DEV__ at all", N, [["  if (__DEV__ !== true) return false;\n", ""], ["resolveAppEnvironment(ENV, __DEV__)", "resolveAppEnvironment(ENV, true)"]]],
];

function run(app, names) {
  return new Promise((resolve) =>
    execFile(process.execPath, [jest, "--rootDir", app, "-i", "--json", "--silent", ...names], { cwd: app, maxBuffer: 1 << 28 }, (_e, out, err) => {
      try {
        const j = JSON.parse(out);
        const red = j.testResults.flatMap((f) => f.assertionResults.filter((a) => a.status === "failed").map((a) => a.title));
        const broken = j.testResults.filter((f) => f.status === "failed" && f.assertionResults.length === 0).map((f) => f.message.slice(0, 200));
        resolve(broken.length ? `BROKEN ${broken[0]}` : red.length ? `red ${red.length} [${red[0].slice(0, 90)}]` : `SURVIVES (${j.numPassedTests} passed)`);
      } catch {
        resolve(`no result ${String(err).slice(0, 200)}`);
      }
    }),
  );
}

async function worker(name) {
  const { app, src } = setup(name);
  const lines = [`${name} | unchanged | ${await run(app, TESTS.map((t) => `${t}.test`))}`];
  if (name === "new") lines.push(`${name} | unchanged, my probe | ${await run(app, ["captureOrder.probe"])}`);
  for (const [label, file, change] of M) {
    const source = src[file];
    let changed = source;
    let ok = true;
    if (typeof change === "function") changed = change(source);
    else
      for (const [from, to] of change) {
        const env = name === "new" ? "BUILD_APP_ENV" : "process.env.EXPO_PUBLIC_APP_ENV";
        const f = from.replace("ENV", (m) => (from.includes("(ENV") || from.includes("!ENV") ? env : m));
        const t = to.replace("(ENV", `(${env}`);
        if (changed.split(f).length !== 2) ok = false;
        changed = changed.replace(f, () => t);
      }
    if (!ok || changed === source) {
      lines.push(`${name} | ${label} | not applicable`);
      continue;
    }
    fs.writeFileSync(path.join(app, "src/calls", file), changed);
    const own = await run(app, [file === N ? "nativeBridges.test" : "androidCapture.test"]);
    const probe = name === "new" && file === C ? ` | my probe ${await run(app, ["captureOrder.probe"])}` : "";
    fs.writeFileSync(path.join(app, "src/calls", file), source);
    lines.push(`${name} | ${label} | ${own}${probe}`);
  }
  return lines;
}

(async () => {
  const all = await Promise.all([worker("new"), worker("old")]);
  console.log(all.flat().join("\n"));
})();
