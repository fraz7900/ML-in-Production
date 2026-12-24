// node run-faults.cjs [fault...]: runs the three test files of the machine once for each fault, five at a time, each with its
// own cache folder, and prints which tests noticed it.
const { spawn } = require("node:child_process");
const { writeFileSync, mkdirSync } = require("node:fs");
const { join } = require("node:path");

const faults = require("./faults.cjs");

const app = join(__dirname, "../../projects/yaarian/apps/mobile");
const jest = join(app, "../../node_modules/.bin/jest");
const names = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(faults);
mkdirSync(join(__dirname, "logs"), { recursive: true });

function runOne(name) {
  return new Promise((resolve) => {
    const child = spawn(jest, ["--config", join(__dirname, "jest.config.cjs"), "--runInBand", "__tests__/ask"],
      { cwd: app, env: { ...process.env, FAULT: name } });
    let out = "";
    child.stdout.on("data", (part) => { out += part; });
    child.stderr.on("data", (part) => { out += part; });
    child.on("close", (status) => {
      writeFileSync(join(__dirname, "logs", `${name}.log`), out);
      const red = [...new Set([...out.matchAll(/^\s+● (.*)$/gm)].map((found) => found[1]))];
      const applied = out.includes(`FAULT APPLIED ${name}`) ? "" : "NOT APPLIED ";
      console.log(`${name}: ${applied}${status === 0 ? "ALL GREEN" : `red ${red.length}: ${red[0]}`}`);
      resolve();
    });
  });
}
async function lane() {
  for (let name = names.shift(); name !== undefined; name = names.shift()) await runOne(name);
}
Promise.all(Array.from({ length: 5 }, lane));
