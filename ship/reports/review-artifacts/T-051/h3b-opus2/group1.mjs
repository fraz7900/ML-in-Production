// loggers.mjs with real settings (issuer: a closed port here) on four Caddyfiles side by side, under one hold of the lock.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const run = (name, mode) => new Promise((resolve) => {
  const child = spawn(process.execPath, [at("./loggers.mjs"), at(`./${name}.Caddyfile`), mode]);
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => resolve({ name, code, out }));
});
const all = await Promise.all([run("closed", "real"), run("proposed", "real"), run("nofilter", "real"), run("noregexp", "real")]);
for (const { name, code, out } of all) {
  console.log(`######## ${name}, real settings: exit ${code}`);
  // The first two whole; of the planted faults the verdict lines only.
  console.log(name === "closed" || name === "proposed" ? out : out.split("\n").filter((row) => /^(FAIL|in all|down)/.test(row)).join("\n"));
}
