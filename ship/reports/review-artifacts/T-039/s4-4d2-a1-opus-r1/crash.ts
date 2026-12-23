/** Probe 3: killed at random moments of a write; a file size limit as the full disk; the first look at the database. */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { recordText, takeServerRead, writeRecord, type Server } from "../../projects/yaarian/scripts/phone-record.js";

const self = fileURLToPath(import.meta.url);
const dir = join(dirname(self), `crash-${process.pid}`);
const [, , role, target = "", length = "0"] = process.argv;
const body = (n: number) => `${JSON.stringify({ end: "not finished", fill: "x".repeat(n) })}\n`;

if (role === "loop") {
  for (;;) writeRecord(target, body(400_000 + Math.floor(Math.random() * 400_000)));
} else if (role === "once") {
  try { writeRecord(target, body(Number(length))); console.log("written"); } catch (error) { console.log("failed", (error as NodeJS.ErrnoException).code); }
} else void (async () => {
  const path = join(dir, "runs", "a.json");
  writeRecord(path, body(10));
  let bad = 0;
  let parts = 0;
  for (let i = 0; i < 30; i++) {
    const child = spawn(process.execPath, ["--import", "tsx", self, "loop", path], { stdio: "ignore" });
    await new Promise((resolve) => { setTimeout(resolve, 450 + Math.random() * 100); });
    child.kill("SIGKILL");
    await new Promise((resolve) => { child.once("close", resolve); });
    try { if (JSON.parse(readFileSync(path, "utf8")).end !== "not finished") bad += 1; } catch { bad += 1; }
    if (existsSync(`${path}.part`)) parts += 1;
  }
  console.log(`H. 30 kills: unreadable files ${bad}, a .part left ${parts} times, mode ${(statSync(path).mode & 0o777).toString(8)}, size at the end ${statSync(path).size}`);

  const full = join(dir, "full", "b.json");
  writeRecord(full, body(10));
  const before = readFileSync(full, "utf8");
  const said = spawnSync("bash", ["-c", 'ulimit -f 100; exec "$0" --import tsx "$1" once "$2" 900000', process.execPath, self, full], { encoding: "utf8" });
  console.log("I. size limit as a full disk:", said.stdout.trim() || said.signal, "| old file unchanged:", readFileSync(full, "utf8") === before, "| .part left:", existsSync(`${full}.part`));

  const server: Server = { reason: "the run's database could not be read", lastRead: null, changes: [] };
  const at = new Date(1_766_500_020_000);
  takeServerRead(server, { from: 100_000, to: 100_010 }, [{ state: "ended", created_at: at, accepted_at: at }], 1);
  const record = JSON.parse(recordText({ startWall: 1_766_500_000_000, start: 0, commit: "abc", proof: "b", tracks: [], server }, "ended by hand"));
  console.log("J. database first readable at 100 s:", JSON.stringify(record.server));
})();
