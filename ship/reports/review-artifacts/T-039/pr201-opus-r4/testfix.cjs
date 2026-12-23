// F-T-039-522: the repaired nativeBridges.test.ts (only in private copies) on the PR's code and on three broken copies.
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");
const app = path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
const jest = path.resolve(__dirname, "../../projects/yaarian/node_modules/jest/bin/jest.js");
const swap = (s, a, b) => {
  if (s.split(a).length !== 2) throw new Error(`${s.split(a).length - 1} matches: ${a}`);
  return s.replace(a, () => b);
};
const testFile = fs.readFileSync(path.join(app, "__tests__/nativeBridges.test.ts"), "utf8");
let repaired = swap(testFile, "async function useNative(", `async function withBuildEnvAsync<T>(env: string | undefined, platform: string, dev: boolean, run: () => Promise<T>): Promise<T> {
  const before = { dev: __DEV__, env: process.env.EXPO_PUBLIC_APP_ENV, os: Platform.OS };
  const set = (e: string | undefined, os: string, d: boolean): void => {
    (globalThis as unknown as { __DEV__: boolean }).__DEV__ = d;
    if (e === undefined) delete process.env.EXPO_PUBLIC_APP_ENV;
    else process.env.EXPO_PUBLIC_APP_ENV = e;
    Object.defineProperty(Platform, "OS", { configurable: true, value: os });
  };
  set(env, platform, dev);
  try {
    return await run();
  } finally {
    set(before.env, before.os, before.dev);
  }
}

async function useNative(`);
repaired = swap(repaired, 'await withBuildEnv("production", "android", false, async () => {', 'await withBuildEnvAsync("production", "android", false, async () => {');
repaired = swap(repaired, "    const result = await useNative(env, platform, dev);\n", `    const result = await useNative(env, platform, dev);
    const shared = withBuildEnv("development", "android", true, () => createAndroidDevNative(parts)).audio;
    expect(result.audio).not.toBe(shared);
`);
const source = fs.readFileSync(path.join(app, "src/calls/nativeBridges.ts"), "utf8");
const gum = 'const { mediaDevices } = loadGated(() => require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc"));';
const cases = [
  ["PR code", source],
  ["H1 getUserMedia asks only for the platform", swap(source, gum, 'if (readPlatformOs() !== "android") throw new Error(UNAVAILABLE);\n    const { mediaDevices } = require("@livekit/react-native-webrtc") as typeof import("@livekit/react-native-webrtc");')],
  ["H2 audio asks only for the platform", swap(source, "  if (!androidDevBridgesAllowed()) throw new Error(UNAVAILABLE);", `  if (String(load).includes("AudioSession") ? readPlatformOs() !== "android" : !androidDevBridgesAllowed()) throw new Error(UNAVAILABLE);`)],
  ["G6 factory does not ask", swap(source, "  if (!androidDevBridgesAllowed()) return createUnavailableNative(parts);\n", "")],
];
const run = (root) =>
  new Promise((resolve) =>
    execFile(process.execPath, [jest, "--rootDir", root, "-i", "--json", "--silent", "nativeBridges.test"], { maxBuffer: 1 << 28 }, (_e, out) => {
      const j = JSON.parse(out);
      resolve(`${j.numPassedTests} passed, ${j.numFailedTests} red`);
    }),
  );
async function worker(name, jobs) {
  const root = path.join(__dirname, name, "apps/mobile");
  for (let job = jobs.shift(); job; job = jobs.shift()) {
    fs.writeFileSync(path.join(root, "src/calls/nativeBridges.ts"), job[1]);
    fs.writeFileSync(path.join(root, "__tests__/nativeBridges.test.ts"), testFile);
    const before = await run(root);
    fs.writeFileSync(path.join(root, "__tests__/nativeBridges.test.ts"), repaired);
    console.log(`${job[0]}: PR tests ${before}; repaired tests ${await run(root)}`);
  }
  fs.writeFileSync(path.join(root, "src/calls/nativeBridges.ts"), source);
  fs.writeFileSync(path.join(root, "__tests__/nativeBridges.test.ts"), testFile);
}
const jobs = [...cases];
Promise.all([worker("w1", jobs), worker("w2", jobs)]).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
