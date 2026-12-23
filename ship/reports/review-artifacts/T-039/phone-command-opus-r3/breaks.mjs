// node data/phone-command-opus-r3/breaks.mjs : runs the new test file once as it is and once per breakage, two at a time.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { BREAKS } from "./break-list.mjs";
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const tmp = mkdtempSync(at("./breaks-"));
const one = (name) => new Promise((done) => {
  const child = spawn(process.execPath, ["--import", at("../../projects/yaarian/node_modules/tsx/dist/loader.mjs"), "--import", at("./break-hook.mjs"), at("../../projects/yaarian/scripts/phone-test-gate.test.ts")],
    { env: { ...process.env, BREAK: name, TMPDIR: tmp, TSX_DISABLE_CACHE: "1", NO_COLOR: "1" }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  child.once("close", (code) => {
    const failed = Number(/(?:#|ℹ) fail (\d+)/.exec(out)?.[1] ?? -1);
    const applied = name === "none" || out.includes("BREAK applied");
    console.log(`${name}: exit ${code}, failed ${failed}, ${applied ? "applied" : "NOT APPLIED"}${failed === -1 ? `\n${out.slice(-600)}` : ""}`);
    done();
  });
});
const names = Object.keys(BREAKS);
await Promise.all([0, 1].map(async () => { while (names.length) await one(names.shift()); }));
