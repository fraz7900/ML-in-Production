// Review scratch: copies of the mobile app (the app itself is not changed) with the slices' tests, both round-1 probe sets and mine.
// Usage: node setup.cjs
const { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const app = path.join(root, "projects/yaarian/apps/mobile");
const modules = path.join(root, "projects/yaarian/node_modules");
const reviews = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-039";
const PARTS = ["App.tsx", "app.json", "dev", "index.ts", "package.json", "src", "test-support", "tsconfig.json"];
const TESTS = ["t039-s4-1-harness", "t039-s4-1-pairing", "t039-s4-2a-call", "t039-s4-2a-wiring", "t039-s4-2b-report", "t039-s4-2d-screens", "t039-s4-2f-screen"];

if (!existsSync(path.join(__dirname, "node_modules"))) symlinkSync(modules, path.join(__dirname, "node_modules"));
for (const name of ["copy0", "copy1", "probe"]) {
  const copy = path.join(__dirname, name);
  mkdirSync(path.join(copy, "__tests__"), { recursive: true });
  for (const part of PARTS) cpSync(path.join(app, part), path.join(copy, part), { recursive: true });
  if (name !== "probe") for (const test of TESTS) cpSync(path.join(app, "__tests__", `${test}.test.ts`), path.join(copy, "__tests__", `${test}.test.ts`));
}

const absolute = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/";
for (const name of ["both", "more", "review", "guide", "wrap", "sample", "audio", "earlier"]) {
  const text = readFileSync(path.join(reviews, "s4-2f-astra-r1", `${name}.test.ts`), "utf8")
    .replaceAll(`${absolute}node_modules/react`, "react")
    .replaceAll("../../projects/yaarian/apps/mobile/node_modules/react", "react")
    .replaceAll(absolute, "../")
    .replaceAll("../../projects/yaarian/apps/mobile/", "../");
  writeFileSync(path.join(__dirname, "probe/__tests__", `astra-${name}.test.ts`), text);
}

// The author's two-phone world, stricter: the server refuses a call between people who are no longer friends, and a
// screen that is gone has no socket.
const slice = readFileSync(path.join(app, "__tests__/t039-s4-2f-screen.test.ts"), "utf8");
const swap = (text, from, to) => {
  if (!text.includes(from)) throw new Error(`not patched: ${from}`);
  return text.replace(from, () => to);
};
let helpers = slice.slice(0, slice.indexOf("test.each(["));
helpers = swap(helpers, '    if (spec.path === "/v1/calls") {\n', '    if (spec.path === "/v1/calls") {\n      if (!friends) throw new ApiError("not_found", 404);\n');
helpers = swap(helpers, "  return { ...phones, rooms };", "  return { ...phones, rooms, friends: () => friends, call: () => call };");
helpers = swap(helpers, "      api, scope, runtime, finish,", "      overlay, report, native, api, scope, runtime, finish,");
helpers = swap(helpers, "onEvent: (event: ServerEvent) => void }) => (mockSockets.set(options.token, options.onEvent), () => undefined)", "onEvent: (event: ServerEvent) => void; onStatus: (status: string) => void }) => (mockSockets.set(options.token, options.onEvent), queueMicrotask(() => options.onStatus(\"open\")), () => void mockSockets.delete(options.token))");
helpers = swap(helpers, "mockSockets.get(id)!({", "mockSockets.get(id)?.({");
for (const name of ["taps", "state", "walk", "words"]) {
  const body = path.join(reviews, "s4-2f-opus-r1", `${name}.body.ts`);
  writeFileSync(path.join(__dirname, "probe/__tests__", `old-${name}.test.ts`), helpers + readFileSync(body, "utf8").replace(/^import .*safetyOutbox";$/m, ""));
}
for (const name of ["mine", "steps", "long"]) {
  const body = path.join(__dirname, `${name}.body.ts`);
  if (existsSync(body)) writeFileSync(path.join(__dirname, "probe/__tests__", `my-${name}.test.ts`), helpers + readFileSync(body, "utf8"));
}
for (const [config, copy] of [["copy0", "copy0"], ["copy1", "copy1"], ["probe", "probe"]]) {
  writeFileSync(path.join(__dirname, `${config}.jest.json`), JSON.stringify({
    preset: "jest-expo", rootDir: path.join(__dirname, copy), maxWorkers: 1,
    modulePaths: [path.join(app, "node_modules"), modules],
    cacheDirectory: path.join(__dirname, `${config}-cache`),
  }));
}
console.log("copies made");
