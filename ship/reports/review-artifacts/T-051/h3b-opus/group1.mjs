// Runs my light checks side by side under one hold of the lock, and prints each one's words whole.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const at = (path) => fileURLToPath(new URL(path, import.meta.url));
const run = (name, args) => new Promise((resolve) => {
  const begin = Date.now();
  const child = spawn(process.execPath, args.map((one, index) => index === 0 ? at(one) : one));
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => resolve(`######## ${name}: exit ${code}, ${((Date.now() - begin) / 1000).toFixed(0)} s\n${out}`));
});
console.log(await run("variants", ["./variants.mjs"]));
const all = await Promise.all([
  run("log with a public-style issuer for other names", ["./logs.mjs", at("./issuer.Caddyfile")]),
  run("the same with the repair", ["./logs.mjs", at("./repair.Caddyfile")]),
  run("forms", ["./forms.mjs"]),
  run("adapt", ["./adapt.mjs", at("./issuer.Caddyfile"), at("./repair.Caddyfile")]),
]);
for (const one of all) console.log(one);
