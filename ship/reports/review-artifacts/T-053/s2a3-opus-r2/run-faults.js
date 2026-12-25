// Four faults at a time, each with its own jest cache, over the slices' tests and their neighbours. Args: names.
const { spawn } = require("node:child_process");
const path = require("node:path");
const app = path.resolve(__dirname, "../../projects/yaarian/apps/mobile");
const jest = path.resolve(app, "../../node_modules/.bin/jest");
const TESTS = process.env.TESTS ?? "apps/mobile/__tests__/(suspended|reportWords|client|session|signedInApp|pr200-approot|unknownFields)";
const faults = Object.keys(require("./faults.js"));
const wanted = process.argv.length > 2 ? process.argv.slice(2) : ["none", ...faults];
const one = (fault) => new Promise((done) => {
  const run = spawn(jest, ["--config", path.join(__dirname, "jest.config.js"), "--runInBand", TESTS], { cwd: app, env: { ...process.env, FAULT: fault } });
  let out = "";
  run.stdout.on("data", (part) => (out += part));
  run.stderr.on("data", (part) => (out += part));
  run.on("close", (status) => {
    const put = fault === "none" || out.includes(`fault ${fault} put in`);
    const failed = [...new Set(out.match(/● .*/g) ?? [])].filter((line) => line.includes("›") || !line.includes("Console")).slice(0, 2).join(" | ");
    console.log(`${fault}: ${put ? "" : "NOT PUT IN "}${status === 0 ? "NOT NOTICED" : "noticed"} ${out.match(/Tests: .*/)?.[0] ?? "no result"} ${failed.slice(0, 220)}`);
    done();
  });
});
const worker = async () => { for (let next = wanted.shift(); next !== undefined; next = wanted.shift()) await one(next); };
void Promise.all(Array.from({ length: 6 }, worker));
