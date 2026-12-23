/** 644: "reading one screen reads all of them" in the scratch copy app/, against my whole-app test for it; puts the file back. */
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const target = path.join(__dirname, "app/src/viewmodel/safetyOutbox.ts");
const original = fs.readFileSync(target, "utf8");
const from = "this.said = this.said.filter((item) => item.screen !== screen);";
if (original.split(from).length !== 2) throw new Error("pattern not found once");
const run = () => {
  const result = spawnSync("node_modules/.bin/jest", ["--maxWorkers=1", "-c", path.join(__dirname, "jest.cjs"), "t033-s3e-opus-r3-real", "-t", "644"], {
    cwd: path.join(__dirname, "../../projects/yaarian"),
    encoding: "utf8",
  });
  return /^Tests:.*$/m.exec(result.stderr)?.[0] ?? result.stderr.slice(0, 300);
};
console.log(`as it is: ${run()}`);
fs.writeFileSync(target, original.replace(from, "this.said = [];"));
try {
  console.log(`broken:   ${run()}`);
} finally {
  fs.writeFileSync(target, original);
}
