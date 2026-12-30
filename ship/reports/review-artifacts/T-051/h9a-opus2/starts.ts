// F-T-051-891: which start hangs? Each kind five at a time; the built command twenty times. About 30 s.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, constants, mkdtempSync, openSync, writeSync } from "node:fs";
import { join } from "node:path";

const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const BACKEND = `${ROOT}/projects/yaarian/services/backend`;
const SCRATCH = mkdtempSync(`${ROOT}/data/h9a-opus2/starts-`);
const KILL_MS = 6_000; // a sound run ends in under 3 s
let n = 0;
function fullPipe() {
  const path = join(SCRATCH, `pipe${n += 1}`);
  execFileSync("mkfifo", [path]);
  const filler = openSync(path, constants.O_RDWR | constants.O_NONBLOCK);
  const writer = openSync(path, "w");
  for (const chunk of [Buffer.alloc(4096, "x"), Buffer.from("x")]) {
    try { for (;;) writeSync(filler, chunk); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EAGAIN") throw error; }
  }
  return { writer, close: () => { closeSync(writer); closeSync(filler); } };
}
function once(url: string, args: string[], both: boolean) {
  const pipe = fullPipe();
  return new Promise<string>((resolve) => {
    const started = Date.now(); let err = "";
    const child = spawn(process.execPath, args, { cwd: BACKEND, stdio: ["ignore", pipe.writer, both ? pipe.writer : "pipe"],
      env: { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: url } });
    child.stderr?.on("data", (d) => { err += d; });
    const kill = setTimeout(() => child.kill("SIGKILL"), KILL_MS);
    child.on("close", (code) => { clearTimeout(kill); pipe.close();
      resolve(`${code === null ? "HUNG" : `exit ${code}`}${err && ` ${JSON.stringify(err)}`} ${Math.round((Date.now() - started) / 100) / 10}s`); });
  });
}
// The proposed repair: tsx's compiler process does not get the command's stderr.
const OWN_STDERR = `data:text/javascript,${encodeURIComponent('import cp from "node:child_process"; const { spawn } = cp; '
  + 'cp.spawn = (file, args, options) => spawn(file, args, { ...options, stdio: ["pipe", "pipe", "ignore"] });')}`;

async function main() {
  const { isolatedDatabase } = await import(`${BACKEND}/src/test-db.ts`);
  const db = await isolatedDatabase();
  const url: string = db.config.DATABASE_URL;
  const tsx = ["--import", "tsx", "src/staff/waiting.ts"];
  const repaired = ["--import", "tsx", "--import", OWN_STDERR, "src/staff/waiting.ts"];
  const built = ["dist/staff/waiting.js"];
  try {
    for (const [name, args, both, times] of [["tsx, stdout alone", tsx, false, 5], ["tsx, both on one pipe", tsx, true, 5],
      ["tsx repaired, stdout alone", repaired, false, 5], ["tsx repaired, both on one pipe", repaired, true, 5],
      ["built, stdout alone", built, false, 20], ["built, both on one pipe", built, true, 20]] as const) {
      const results: string[] = [];
      while (results.length < times) results.push(...await Promise.all([1, 2, 3, 4, 5].map(() => once(url, [...args], both))));
      console.log(`${name}: hung ${results.filter((r) => r.startsWith("HUNG")).length} of ${times}\n  ${results.join(" | ")}`);
    }
  } finally {
    await db.close();
  }
}
main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
