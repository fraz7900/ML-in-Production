// Review scratch: runs one script test file on ONE processor core that it shares with busy loops, to see what fails first.
// Usage: node load.cjs <core> <busy loops> <file name>
const { spawn, spawnSync } = require("node:child_process");
const path = require("node:path");
const [core, count, file] = process.argv.slice(2);
const root = path.resolve(__dirname, "../../projects/yaarian");
const busy = Array.from({ length: Number(count) }, () => spawn("taskset", ["-c", core, process.execPath, "-e", "const end = Date.now() + 70000; while (Date.now() < end);"], { stdio: "ignore" }));
const began = Date.now();
const result = spawnSync("taskset", ["-c", core, path.join(root, "node_modules/.bin/tsx"), "--test", path.join(root, "scripts", file)], { cwd: root, encoding: "utf8", timeout: 65_000 });
const seconds = ((Date.now() - began) / 1_000).toFixed(1);
for (const child of busy) child.kill("SIGKILL");
const lines = `${result.stdout}${result.stderr}`.split("\n").filter((line) => /✖|AssertionError|ERR_|ENOENT|ℹ (pass|fail)/.test(line));
console.log(`${file}, ${count} busy loops: ${seconds} s, exit ${result.status}\n${[...new Set(lines)].slice(0, 14).map((line) => line.slice(0, 200)).join("\n")}`);
