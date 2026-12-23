// Broken copies. Each: change one place in a private copy, run the PR's own three test files, then my probes.
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const jest = path.resolve(__dirname, "../../projects/yaarian/node_modules/jest/bin/jest.js");
const realCalls = path.resolve(__dirname, "../../projects/yaarian/apps/mobile/src/calls");
const N = "nativeBridges.ts";
const A = "androidAudioBridge.ts";
const C = "androidCapture.ts";
const G = "loadGated(() => ";
const lk = '(require("@livekit/react-native") as typeof import("@livekit/react-native")).AudioSession)';
const M = [
  ["G1 no __DEV__ check", N, "  if (__DEV__ !== true) return false;\n", ""],
  ["G2 missing env allowed", N, "  if (!process.env.EXPO_PUBLIC_APP_ENV) return false;\n", ""],
  ["G3 any environment", N, "environment === null || !allowsLoopback(environment)", "environment === null"],
  ["G4 unknown env passes", N, "environment === null || !allowsLoopback(environment)", "environment !== null && !allowsLoopback(environment)"],
  ["G5 any platform", N, 'return readPlatformOs() === "android";', "return true;"],
  ["G6 factory does not ask", N, "  if (!androidDevBridgesAllowed()) return createUnavailableNative(parts);\n", ""],
  ["G7 loader does not ask", N, "  if (!androidDevBridgesAllowed()) throw new Error(UNAVAILABLE);\n", ""],
  ...["configureAudio(config)", "startAudioSession()", "stopAudioSession()", "getAudioOutputs()", "selectAudioOutput(deviceId)"].map((call, i) => [
    `G8.${i} ${call} ungated`, N, `${G}${lk}.${call}`, `(${lk.slice(0, -1)}).${call}`,
  ]),
  ["G9 permission ungated", N, 'loadGated(() => require("react-native") as typeof import("react-native"))', '(require("react-native") as typeof import("react-native"))'],
  ["G10 getUserMedia ungated", N, 'loadGated(() => require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc"))', '(require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc"))'],
  ["G11 a new queue each time", N, "if (sharedAndroidAudioQueue === null) {", "if (true) {"],
  ["G12 gate answer cached once true", N, "function androidDevBridgesAllowed(): boolean {\n", "let opened = false;\nfunction androidDevBridgesAllowed(): boolean {\n  if (opened) return true;\n  opened = gate();\n  return opened;\n}\nfunction gate(): boolean {\n"],
  ["A1 late answer refused by the clock", A, "(value) => finish({ ok: true, value }),", "(value) => finish(performance.now() < 0 || !late() ? { ok: true, value } : { ok: false }),"],
  ["A2 no timer on a step", A, "    cancel = schedule(() => finish({ ok: false }), remainingMs);\n", ""],
  ["A3 final read may last 2 s", A, "session.getAudioOutputs(), AUDIO_FINAL_READ_TIMEOUT_MS, schedule", "session.getAudioOutputs(), AUDIO_CONFIRM_TIMEOUT_MS, schedule"],
  ["A4 no final read", A, "return read.ok && predicate(read.value);", "return false && read.ok && predicate(read.value as never);"],
  ["A5 start mark after the answer", A, "          startDispatched = true; // F-T-039-481: set only when startAudioSession is actually called\n          return session.startAudioSession();", "          return session.startAudioSession().then((x) => { startDispatched = true; return x; });"],
  ["A6 stopped without a filled list", A, "      if (!hadFilled) return ack(false, confirmedActive);\n", ""],
  ["C1 ended track accepted", C, ' || raw.readyState !== "live") {', ") {"],
  ["C2 stream not released (used)", C, "      releaseStream(stream);\n      return wrapTrack(raw);", "      return wrapTrack(raw);"],
  ["C3 stream not released (refused)", C, "        releaseStream(stream);\n        return null;", "        return null;"],
  ["C4 stream released with its tracks", C, "stream.release?.(false)", "stream.release?.()"],
  ["C5 throwing listener stops the rest", C, "      try {\n        listener();\n      } catch {\n        // F-T-039-466: one throwing listener must not block others or log error text\n      }", "      listener();"],
  ["C6 told twice after native ended", C, '    if (raw.readyState !== "live") stopNotified = true;\n', ""],
  ["C7 refused tracks not stopped", C, "        stopAll(tracks);\n        releaseStream", "        releaseStream"],
  ["C8 a release that throws escapes", C, "  try {\n    stream.release?.(false);\n  } catch {\n    // never log stream id or library error text\n  }", "  stream.release?.(false);"],
  ["H1 getUserMedia asks only for the platform", N, 'const { mediaDevices } = loadGated(() => require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc"));', 'if (readPlatformOs() !== "android") throw new Error(UNAVAILABLE);\n    const { mediaDevices } = require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc");'],
  ["H2 audio asks only for the platform", N, "function loadGated<T>(load: () => T): T {\n  if (!androidDevBridgesAllowed())", "function loadGated<T>(load: () => T): T {\n  if (String(load).includes('AudioSession') ? readPlatformOs() !== 'android' : !androidDevBridgesAllowed())"],
  ["H3 no use of __DEV__ at all", N, "  if (__DEV__ !== true) return false;\n  if (!process.env.EXPO_PUBLIC_APP_ENV) return false;\n  const environment = resolveAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV, __DEV__);", "  if (!process.env.EXPO_PUBLIC_APP_ENV) return false;\n  const environment = resolveAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV, true);"],
  ["FIX value read once at load", N, "function androidDevBridgesAllowed(): boolean {\n  if (__DEV__ !== true) return false;\n  if (!process.env.EXPO_PUBLIC_APP_ENV) return false;\n  const environment = resolveAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV, __DEV__);", "const BUILD_APP_ENV = process.env.EXPO_PUBLIC_APP_ENV;\nfunction androidDevBridgesAllowed(): boolean {\n  if (__DEV__ !== true) return false;\n  if (!BUILD_APP_ENV) return false;\n  const environment = resolveAppEnvironment(BUILD_APP_ENV, __DEV__);"],
];

function run(root, names) {
  return new Promise((resolve) =>
    execFile(process.execPath, [jest, "--rootDir", root, "-i", "--json", "--silent", ...names], { maxBuffer: 1 << 28 }, (_e, out) => {
      try {
        const j = JSON.parse(out);
        const red = j.testResults.flatMap((f) => f.assertionResults.filter((a) => a.status === "failed").map((a) => a.fullName));
        resolve({ red, broken: j.testResults.filter((f) => f.status === "failed" && f.assertionResults.length === 0).map((f) => f.message.slice(0, 200)) });
      } catch {
        resolve({ red: [], broken: ["no result"] });
      }
    }),
  );
}

async function worker(name, jobs, results) {
  const root = path.join(__dirname, name, "apps/mobile");
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    const [label, file, from, to] = job;
    const source = fs.readFileSync(path.join(realCalls, file), "utf8");
    if (source.split(from).length !== 2) {
      results.push(`${label}: NOT APPLIED (${source.split(from).length - 1} matches)`);
      continue;
    }
    let changed = source.replace(from, () => to);
    if (label.startsWith("A1")) {
      changed = changed.replace("    let settled = false;\n", "    let settled = false;\n    const t0 = clockNow();\n    const late = (): boolean => clockNow() - t0 >= remainingMs;\n");
      changed = changed.replace("  let confirmedActive = false;\n", "  clockNow = now;\n  let confirmedActive = false;\n");
      changed = changed.replace("type StepResult<T>", "let clockNow: () => number = () => 0;\ntype StepResult<T>");
    }
    fs.writeFileSync(path.join(root, "src/calls", file), changed);
    const own = await run(root, ["nativeBridges.test", "androidAudioBridge.test", "androidCapture.test"]);
    const probes = await run(root, [label.startsWith("FIX") ? "runtimeEnv.probe" : file === N ? "gate.probe" : file === A ? "d326.probe" : "capture.probe"]);
    fs.writeFileSync(path.join(root, "src/calls", file), source);
    const say = (r) => (r.broken.length ? `BROKEN ${r.broken[0]}` : r.red.length ? `red ${r.red.length}` : "SURVIVES");
    results.push(`${label}: PR tests ${say(own)}; my probes ${say(probes)}${own.red[0] ? `  [${own.red[0].slice(0, 110)}]` : ""}`);
  }
}

(async () => {
  const only = process.argv[2];
  const jobs = M.filter(([label]) => !only || new RegExp(only).test(label));
  const results = [];
  await Promise.all([worker("w1", jobs, results), worker("w2", jobs, results)]);
  results.sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  console.log(results.join("\n"));
})();
