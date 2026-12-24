// node run-faults.cjs <all|sim|tests> [fault...]: runs the machine's tests (or only the simulation, or all but it) once for each
// fault, six at a time, each with its own cache folder. Prints which tests noticed it.
const { spawn } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const { join } = require("node:path");

const faults = require("./faults.cjs");

const app = join(__dirname, "../../projects/yaarian/apps/mobile");
const jest = join(app, "../../node_modules/.bin/jest");
const [which, ...given] = process.argv.slice(2);
const names = given.length > 0 ? given : Object.keys(faults);
const pattern = { all: "__tests__/ask", sim: "__tests__/askSim", tests: "__tests__/ask(Machine|Waiting|Leaving|Fixes|Holds)" }[which];

function runOne(name) {
  return new Promise((resolve) => {
    const child = spawn(jest, ["--config", join(__dirname, "jest.config.cjs"), "--runInBand", pattern],
      { cwd: app, env: { ...process.env, FAULT: name } });
    let out = "";
    child.stdout.on("data", (part) => { out += part; });
    child.stderr.on("data", (part) => { out += part; });
    child.on("close", (status) => {
      writeFileSync(join(__dirname, "logs", `${which}-${name}.log`), out);
      const red = [...new Set([...out.matchAll(/^\s+● (.*)$/gm)].map((found) => found[1]))];
      const broken = [...out.matchAll(/^\s+\+\s+"(.*)": (\d+),$/gm)].map((found) => `${found[1]} @${found[2]}`).join(" | ");
      const applied = out.includes(`FAULT APPLIED ${name}`) ? "" : "NOT APPLIED ";
      console.log(`${name}: ${applied}${status === 0 ? "ALL GREEN" : `red ${red.length}: ${which === "sim" ? broken : red[0]}`}`);
      resolve();
    });
  });
}
async function lane() {
  for (let name = names.shift(); name !== undefined; name = names.shift()) await runOne(name);
}
Promise.all(Array.from({ length: 6 }, lane));
