// node data/phone-command-opus-r3/own-tests.mjs NAME : one test file of the tool, temp files inside this folder, at most 80 s.
// The tests set their own lock file and expect the owner file beside it, so neither is set here.
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { fileURLToPath } from "node:url";
const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const tmp = mkdtempSync(at("./own-"));
const name = process.argv[2];
const env = { ...process.env, TMPDIR: tmp, TSX_DISABLE_CACHE: "1", NO_COLOR: "1" };
const child = spawn(process.execPath, ["--import", at("../../projects/yaarian/node_modules/tsx/dist/loader.mjs"), at(`../../projects/yaarian/scripts/${name}.test.ts`)], { env, stdio: ["ignore", "pipe", "pipe"] });
let out = "";
child.stdout.on("data", (c) => (out += c));
child.stderr.on("data", (c) => (out += c));
const limit = setTimeout(() => { out += "\nENDED BY THE LIMIT OF 80 s"; child.kill("SIGKILL"); }, 80_000);
child.once("close", (code, signal) => {
  clearTimeout(limit);
  const count = (w) => new RegExp(`(?:#|ℹ) ${w} (\\d+)`).exec(out)?.[1];
  console.log(`${name}: exit ${code ?? signal}, pass ${count("pass")}, fail ${count("fail")}${code === 0 ? "" : `\n${out.slice(-3000)}`}`);
});
