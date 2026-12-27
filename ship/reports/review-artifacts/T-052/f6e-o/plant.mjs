// node plant.mjs none hourEarly ...: one fault at a time, the erase tests and db tests on the clean copy.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
const cwd = "data/f6e-o/clean/projects/yaarian"; const marks = "data/f6e-o/marks.log";
const count = (id) => fs.existsSync(marks) ? fs.readFileSync(marks, "utf8").split("\n").filter((l) => l.startsWith(id + " ")).length : 0;
for (const id of process.argv.slice(2)) {
  const before = count(id); const t = Date.now();
  const r = spawnSync("node_modules/.bin/vitest", ["run", "--config", "../../plant.config.mjs", "src/safety/erase", "src/db"],
    { cwd, encoding: "utf8", timeout: 170_000, env: { ...process.env, PLANT: id === "none" ? "" : id, YAARIAN_TEST_DATABASE: "yaarian_f6eo_test" } });
  fs.writeFileSync(`data/f6e-o/plant-${id}.log`, r.stdout + r.stderr);
  const plain = (r.stdout + r.stderr).replace(/\x1b\[[0-9;]*m/g, "");
  const failed = [...new Set(plain.split("\n").filter((l) => /^ FAIL /.test(l)).map((l) => l.slice(6, 190)))];
  console.log(id, r.status === 0 ? "GREEN" : "RED", "loaded", count(id) - before, ((Date.now() - t) / 1000).toFixed(0) + "s", plain.match(/ Tests .*/)?.[0] ?? plain.slice(-300)); failed.forEach((f) => console.log("   ", f));
}
