// Review scratch, round 3: the second set of probes, put into copy0. Usage: node setup2.cjs
const { readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

const app = path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
const earlier = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-039/phone-screens-astra-r2";
const slice = readFileSync(path.join(app, "__tests__/t039-s4-2a-call.test.ts"), "utf8");
const helpers = slice.slice(0, slice.indexOf('test("from Call to End'));
const target = path.join(__dirname, "copy0/__tests__");

const controls = readFileSync(path.join(earlier, "controls.test.ts"), "utf8");
const body = controls
  .slice(controls.indexOf("import * as React"))
  .replaceAll("../../projects/yaarian/apps/mobile/node_modules/react", "react")
  .replaceAll("../../projects/yaarian/apps/mobile/", "../");
writeFileSync(path.join(target, "r2-controls.test.ts"), `${helpers}${body}\n${readFileSync(path.join(__dirname, "screen.body.ts"), "utf8")}`);
writeFileSync(path.join(target, "r3-client.test.ts"), helpers + readFileSync(path.join(__dirname, "client.body.ts"), "utf8"));
console.log("second set made");
