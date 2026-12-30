// Why does "F-T-051-877: a full pipe that nobody reads" hang when the command is started with tsx? (about 30 s)
// Starts the command with stdout and stderr on ONE full pipe: built, tsx with a warm cache, tsx with an empty cache.
// Says for each run: exit, time, whether an esbuild child was seen, and whether the pipe is blocking (O_NONBLOCK 04000 missing).
import { execFileSync, spawn } from "node:child_process";
import { closeSync, constants, mkdirSync, mkdtempSync, openSync, readFileSync, writeSync } from "node:fs";
import { join } from "node:path";

const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const BACKEND = `${ROOT}/projects/yaarian/services/backend`;
const SCRATCH = mkdtempSync(`${ROOT}/data/h9a-opus2/cause-`);
const KILL_MS = 6_000;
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

const text = (path: string) => { try { return readFileSync(path, "utf8"); } catch { return ""; } };

function once(url: string, args: string[], env: Record<string, string>, sameStderr: boolean) {
  const pipe = fullPipe();
  return new Promise<string>((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, args, { cwd: BACKEND, stdio: ["ignore", pipe.writer, sameStderr ? pipe.writer : "ignore"],
      env: { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: url, ...env } });
    const seen = new Set<string>(); let flags = ""; let wait = "";
    const poll = setInterval(() => {
      for (const task of ["", ...text(`/proc/${child.pid}/task/${child.pid}/children`).trim().split(" ")].filter(Boolean)) {
        if (text(`/proc/${task}/cmdline`).includes("esbuild")) seen.add("esbuild");
      }
      flags = /flags:\s+(\d+)/.exec(text(`/proc/${child.pid}/fdinfo/1`))?.[1] ?? flags;
      wait = text(`/proc/${child.pid}/wchan`) || wait;
    }, 10);
    const kill = setTimeout(() => child.kill("SIGKILL"), KILL_MS);
    child.on("close", (code, signal) => {
      clearInterval(poll); clearTimeout(kill); pipe.close();
      const nonblocking = (parseInt(flags || "0", 8) & constants.O_NONBLOCK) !== 0;
      resolve(`exit=${code} sig=${signal} ${Date.now() - started}ms children=${[...seen].join() || "none"} last flags=${flags} nonblocking=${nonblocking} wchan=${wait}`);
    });
  });
}

async function main() {
  const { isolatedDatabase } = await import(`${BACKEND}/src/test-db.ts`);
  const db = await isolatedDatabase();
  const url: string = db.config.DATABASE_URL;
  const tsx = ["--import", "tsx", "src/staff/waiting.ts"];
  const tmp = (name: string) => { const dir = join(SCRATCH, name); mkdirSync(dir); return { TMPDIR: dir }; };
  const series = async (name: string, args: string[], env: () => Record<string, string>, same: boolean) => {
    for (let i = 1; i <= 3; i += 1) console.log(`${name.padEnd(44)} #${i} ${await once(url, args, env(), same)}`);
  };
  try {
    const own = tmp("one-cache");
    await Promise.all([
      series("built, one pipe", ["dist/staff/waiting.js"], () => ({}), true),
      series("tsx, usual cache in /tmp, one pipe", tsx, () => ({}), true),
      series("tsx, own cache (cold, then warm), one pipe", tsx, () => own, true),
      series("tsx, always cold, one pipe", tsx, () => tmp(`cold-${n}`), true),
    ]);
    await series("tsx, always cold, stdout only", tsx, () => tmp(`cold2-${n}`), false);
  } finally {
    await db.close();
  }
}
main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
