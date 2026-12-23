// Review scratch, round 3: a third copy for the probes on the words, so that the two breakage runs are not disturbed.
// Usage: node setup3.cjs
const { cpSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const app = path.join(root, "projects/yaarian/apps/mobile");
const copy = path.join(__dirname, "copy2");
mkdirSync(path.join(copy, "__tests__"), { recursive: true });
for (const part of ["App.tsx", "app.json", "dev", "index.ts", "package.json", "src", "test-support", "tsconfig.json"]) cpSync(path.join(app, part), path.join(copy, part), { recursive: true });
writeFileSync(path.join(__dirname, "copy2.jest.json"), JSON.stringify({
  preset: "jest-expo", rootDir: copy, maxWorkers: 1,
  modulePaths: [path.join(app, "node_modules"), path.join(root, "projects/yaarian/node_modules")],
  cacheDirectory: path.join(__dirname, "copy2-cache"),
}));
const slice = readFileSync(path.join(app, "__tests__/t039-s4-2a-call.test.ts"), "utf8");
const helpers = slice.slice(0, slice.indexOf('test("from Call to End'));
writeFileSync(path.join(copy, "__tests__/r3-words.test.ts"), helpers + readFileSync(path.join(__dirname, "words.body.ts"), "utf8"));
console.log("third copy made");
