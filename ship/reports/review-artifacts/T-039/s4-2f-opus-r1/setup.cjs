// Review scratch: copies of the mobile app (the app itself is not changed) with the slices' tests, Astra's round-3 probes and mine.
// Usage: node setup.cjs
const { cpSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const app = path.join(root, "projects/yaarian/apps/mobile");
const modules = path.join(root, "projects/yaarian/node_modules");
const astra = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-039/phone-screens-astra-r3";
const PARTS = ["App.tsx", "app.json", "dev", "index.ts", "package.json", "src", "test-support", "tsconfig.json"];
const TESTS = ["t039-s4-1-harness", "t039-s4-1-pairing", "t039-s4-2a-call", "t039-s4-2a-wiring", "t039-s4-2b-report", "t039-s4-2d-screens", "t039-s4-2f-screen"];

if (!existsSync(path.join(__dirname, "node_modules"))) symlinkSync(modules, path.join(__dirname, "node_modules"));
for (const name of ["copy0", "copy1", "probe"]) {
  const copy = path.join(__dirname, name);
  mkdirSync(path.join(copy, "__tests__"), { recursive: true });
  for (const part of PARTS) cpSync(path.join(app, part), path.join(copy, part), { recursive: true });
  if (name !== "probe") for (const test of TESTS) cpSync(path.join(app, "__tests__", `${test}.test.ts`), path.join(copy, "__tests__", `${test}.test.ts`));
  writeFileSync(path.join(__dirname, `${name}.jest.json`), JSON.stringify({
    preset: "jest-expo", rootDir: copy, maxWorkers: 1,
    modulePaths: [path.join(app, "node_modules"), modules],
    cacheDirectory: path.join(__dirname, `${name}-cache`),
  }));
}

for (const name of ["wrap", "sample", "audio", "earlier"]) {
  const text = readFileSync(path.join(astra, `${name}.test.ts`), "utf8")
    .replaceAll("../../projects/yaarian/apps/mobile/node_modules/react", "react")
    .replaceAll("../../projects/yaarian/apps/mobile/", "../");
  writeFileSync(path.join(__dirname, "probe/__tests__", `astra-${name}.test.ts`), text);
}

// The author's two-phone world, stricter: the server refuses a call between two people who are no longer friends.
const slice = readFileSync(path.join(app, "__tests__/t039-s4-2f-screen.test.ts"), "utf8");
const helpers = slice
  .slice(0, slice.indexOf("test.each(["))
  .replace('    if (spec.path === "/v1/calls") {\n', '    if (spec.path === "/v1/calls") {\n      if (!friends) throw new ApiError("not_found", 404);\n')
  .replace("  return { ...phones, rooms };", "  return { ...phones, rooms, friends: () => friends, call: () => call };")
  .replace("      api, scope, runtime, finish,", "      overlay, api, scope, runtime, finish,")
  // A screen that is gone has no socket; a new one opens its own and the app asks the server again.
  .replace("onEvent: (event: ServerEvent) => void }) => (mockSockets.set(options.token, options.onEvent), () => undefined)", "onEvent: (event: ServerEvent) => void; onStatus: (status: string) => void }) => (mockSockets.set(options.token, options.onEvent), queueMicrotask(() => options.onStatus(\"open\")), () => void mockSockets.delete(options.token))")
  .replace("mockSockets.get(id)!({", "mockSockets.get(id)?.({");
for (const part of ["if (!friends) throw new ApiError(\"not_found\", 404);\n      calls", "friends: () => friends", "overlay, api, scope", "mockSockets.delete", "mockSockets.get(id)?.("]) if (!helpers.includes(part)) throw new Error(`helpers not patched: ${part}`);
for (const name of ["taps", "state", "walk", "words"]) {
  writeFileSync(path.join(__dirname, "probe/__tests__", `my-${name}.test.ts`), helpers + readFileSync(path.join(__dirname, `${name}.body.ts`), "utf8"));
}
console.log("copies made");
