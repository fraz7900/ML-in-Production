// node data/s4-4i-opus-r2/control.mjs   Does my own sweep (foreign.mjs kill) notice when the new rule is broken? Changed COPIES of the scripts only.
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { basename, join } from "node:path";
const here = fileURLToPath(new URL("./", import.meta.url)), project = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const BREAKS = [
  ["none", "phone-test-stop.ts", "", ""],
  ["--stop removes also what is not 'made'", "phone-test-stop.ts", 'if (port.state !== "made") {', "if (false) {"],
  ["--stop closes also an app that is not 'made'", "phone-test-stop.ts", 'if (phone.appState === "made") {', "if (true) {"],
  ["the run does not write 'removing'", "phone-test-steps.ts", 'mark("removing");', ""],
];
await Promise.all(BREAKS.map(([name, file, from, to]) => new Promise((done) => {
  const dir = mkdtempSync(join(here, "mut-"));
  cpSync(join(project, "scripts"), join(dir, "scripts"), { recursive: true });
  cpSync(join(project, "package.json"), join(dir, "package.json"));
  for (const extra of ["tsconfig.base.json", "tsconfig.json"]) if (existsSync(join(project, extra))) cpSync(join(project, extra), join(dir, extra));
  for (const beside of ["node_modules", "apps", "infra", "packages", "services"]) symlinkSync(join(project, beside), join(dir, beside));
  const path = join(dir, "scripts", file), text = readFileSync(path, "utf8");
  if (!text.includes(from)) return void (console.log(`NOT APPLIED ${name}`), done());
  writeFileSync(path, text.replace(from, to));
  const child = spawn(process.execPath, [join(here, "foreign.mjs"), "kill"], { env: { ...process.env, SCRIPTS_DIR: `./${basename(dir)}/scripts/` }, stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (c) => (out += c)); child.stderr.on("data", (c) => (out += c));
  const timer = setTimeout(() => child.kill("SIGKILL"), 55_000);
  child.once("close", (code) => { clearTimeout(timer); console.log(`${name}: code ${code}, places with somebody else's touched: ${(out.match(/"(before|after) /g) ?? []).length}`); done(); });
})));
process.exit(0);
