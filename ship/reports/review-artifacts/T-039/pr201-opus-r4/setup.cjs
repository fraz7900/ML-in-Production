// Two private copies of the app (sources and tests copied, packages linked read-only) for probes and broken copies.
const fs = require("node:fs");
const path = require("node:path");
const real = path.resolve(__dirname, "../../projects/yaarian");
for (const name of ["w1", "w2"]) {
  const root = path.join(__dirname, name);
  const app = path.join(root, "apps/mobile");
  fs.mkdirSync(app, { recursive: true });
  const link = (from, to) => fs.existsSync(to) || fs.symlinkSync(from, to);
  link(path.join(real, "node_modules"), path.join(root, "node_modules"));
  link(path.join(real, "apps/mobile/node_modules"), path.join(app, "node_modules"));
  for (const item of ["src", "test-support", "package.json", "tsconfig.json"])
    fs.cpSync(path.join(real, "apps/mobile", item), path.join(app, item), { recursive: true });
  fs.mkdirSync(path.join(app, "__tests__"), { recursive: true });
  for (const t of ["nativeBridges", "androidAudioBridge", "androidCapture"])
    fs.copyFileSync(path.join(real, "apps/mobile/__tests__", `${t}.test.ts`), path.join(app, "__tests__", `${t}.test.ts`));
  for (const p of fs.readdirSync(path.join(__dirname, "probes"))) fs.copyFileSync(path.join(__dirname, "probes", p), path.join(app, "__tests__", p));
}
console.log("ready");
