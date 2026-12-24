// Review scratch: runs jest in the probe copy and prints a short summary. Usage: node run.cjs <log name> <test names...>
const { spawnSync } = require("node:child_process");
const { writeFileSync } = require("node:fs");
const path = require("node:path");
const [log, ...tests] = process.argv.slice(2);
const result = spawnSync(path.join(__dirname, "node_modules/.bin/jest"), ["--config", "../probe.jest.json", "--runInBand", "--forceExit", "--verbose", ...tests], { cwd: path.join(__dirname, "probe"), encoding: "utf8", timeout: 280_000, maxBuffer: 1 << 28 });
const text = `${result.stdout}${result.stderr}`;
writeFileSync(path.join(__dirname, `${log}.log`), text);
console.log(text.split("\n").filter((line) => /✓|✕|●|^Tests:|Expected|Received|^\s+[-+] |rror:|> +\d+ \|/.test(line)).map((line) => line.slice(0, 210)).slice(0, 220).join("\n"), `\nexit ${result.status}`);
