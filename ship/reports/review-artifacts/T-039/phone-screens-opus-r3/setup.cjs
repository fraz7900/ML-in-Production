// Review scratch, round 3: makes two copies of the mobile app (the app itself is not changed) and puts the probes in them.
// Usage: node setup.cjs
const { cpSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "../..");
const app = path.join(root, "projects/yaarian/apps/mobile");
const modules = path.join(root, "projects/yaarian/node_modules");
const earlier = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-039/phone-screens-astra-r2";
const PARTS = ["App.tsx", "app.json", "dev", "index.ts", "package.json", "src", "test-support", "tsconfig.json"];
const TESTS = ["t039-s4-1-harness", "t039-s4-1-pairing", "t039-s4-2a-call", "t039-s4-2a-wiring", "t039-s4-2b-report", "t039-s4-2d-screens"];

for (const name of ["copy0", "copy1"]) {
  const copy = path.join(__dirname, name);
  mkdirSync(path.join(copy, "__tests__"), { recursive: true });
  for (const part of PARTS) cpSync(path.join(app, part), path.join(copy, part), { recursive: true });
  for (const test of TESTS) cpSync(path.join(app, "__tests__", `${test}.test.ts`), path.join(copy, "__tests__", `${test}.test.ts`));
  writeFileSync(path.join(__dirname, `${name}.jest.json`), JSON.stringify({
    preset: "jest-expo", rootDir: copy, maxWorkers: 1,
    modulePaths: [path.join(app, "node_modules"), modules],
    cacheDirectory: path.join(__dirname, `${name}-cache`),
  }));
}

// The slice's own two-phone world (its helpers up to the first test, and `observe`), then my probes.
const slice = readFileSync(path.join(app, "__tests__/t039-s4-2a-call.test.ts"), "utf8");
const helpers = slice.slice(0, slice.indexOf('test("from Call to End'));
const observe = slice.slice(slice.indexOf("/** One phone's lines as words"), slice.indexOf('test("F-T-039-1261, 1262'));
const target = path.join(__dirname, "copy0/__tests__");
writeFileSync(path.join(target, "r3-probe.test.ts"), helpers + observe + readFileSync(path.join(__dirname, "probe.body.ts"), "utf8"));

// The earlier round's own tests, with the paths of this copy. Its fake server had no consent answer in `send`, so its world is replaced.
const astra = readFileSync(path.join(earlier, "review.test.ts"), "utf8").replaceAll("../../projects/yaarian/apps/mobile/", "../");
const body = astra.slice(astra.indexOf("import {createReport}")).replace('import {createReport} from "../dev/harnessReport";\n', "").replace("const observe = ", "const observeOld = ").replaceAll("observe(w.a)", "observeOld(w.a)");
writeFileSync(path.join(target, "r2-astra.test.ts"), helpers + body);
console.log("copies made");
