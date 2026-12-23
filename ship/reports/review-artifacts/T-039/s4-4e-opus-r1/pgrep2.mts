// S4.4b review r1x: "pgrep -af phone-call-test, then kill -INT and kill -CONT on its number". Which number?
// A stand-in named scripts/phone-call-test.ts is started with npx tsx, as a person does it, and suspended like Ctrl-Z.
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const here = import.meta.dirname;
const dir = join(here, "work", `pgrep-${process.pid}`);
mkdirSync(join(dir, "scripts"), { recursive: true });
symlinkSync(join(here, "../../projects/yaarian/node_modules"), join(dir, "node_modules"));
writeFileSync(join(dir, "package.json"), `{"name":"x","private":true,"type":"module"}`);
writeFileSync(join(dir, "scripts/phone-call-test.ts"), `import { writeFileSync } from "node:fs";
process.on("SIGINT", () => { writeFileSync("cleaned", "x"); process.exit(0); });
writeFileSync("ready", String(process.pid)); setInterval(() => {}, 1000);\n`);

const groupOf = (pid: number) => { try { return Number(readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1]!.split(" ")[2]); } catch { return -1; } };
const found = (group: number) => {
  let text = ""; try { text = execFileSync("pgrep", ["-af", "require.*phone-call-test"], { encoding: "utf8" }); } catch { /* none */ }
  return text.trim().split("\n").filter(Boolean).filter((l) => groupOf(Number(l.split(" ")[0])) === group);
};
async function start(n: number) {
  const cwd = join(dir, `run${n}`); mkdirSync(cwd);
  for (const x of ["scripts", "node_modules", "package.json"]) symlinkSync(join(dir, x), join(cwd, x));
  const p = spawn("npx", ["tsx", "scripts/phone-call-test.ts", "--proof", "a"], { cwd, detached: true, stdio: "ignore" });
  for (let i = 0; i < 200 && !existsSync(join(cwd, "ready")); i++) await delay(50);
  process.kill(-p.pid!, "SIGSTOP"); await delay(200);
  return { group: p.pid!, cwd };
}
const first = await start(0);
const rows = found(first.group);
console.log(`pgrep shows ${rows.length} lines for one run:\n${rows.map((r) => `   ${r.replaceAll(here, "<scratch>")}`).join("\n")}`);
console.log(`the program itself is ${readFileSync(join(first.cwd, "ready"), "utf8")}`);
process.kill(-first.group, "SIGKILL");
for (let i = 0; i < rows.length; i++) {
  const r = await start(i + 1);
  const row = found(r.group)[i];
  if (!row) { console.log(`line ${i + 1}: not there`); process.kill(-r.group, "SIGKILL"); continue; }
  const pid = Number(row.split(" ")[0]);
  process.kill(pid, "SIGINT"); process.kill(pid, "SIGCONT"); await delay(2_500);
  console.log(`line ${i + 1}: the run cleaned up: ${existsSync(join(r.cwd, "cleaned"))}; processes left: ${found(r.group).length}`);
  try { process.kill(-r.group, "SIGKILL"); } catch { /* all gone */ }
}
