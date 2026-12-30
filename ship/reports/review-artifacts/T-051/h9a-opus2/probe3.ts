// T-051 H9a round 2: late readers, a slow machine, what stays in the database, and a repair for the red test. About 30 s.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, constants, mkdtempSync, openSync, readSync, writeSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const BACKEND = `${ROOT}/projects/yaarian/services/backend`;
const SCRATCH = mkdtempSync(`${ROOT}/data/h9a-opus2/three-`);
const BUILT = ["dist/staff/waiting.js"];
const KILL_MS = 20_000;
let n = 0;

function fullPipe() {
  const path = join(SCRATCH, `pipe${n += 1}`);
  execFileSync("mkfifo", [path]);
  const filler = openSync(path, constants.O_RDWR | constants.O_NONBLOCK);
  const writer = openSync(path, "w");
  for (const chunk of [Buffer.alloc(4096, "x"), Buffer.from("x")]) {
    try { for (;;) writeSync(filler, chunk); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EAGAIN") throw error; }
  }
  // The filler's end of the FIFO is its own open file, so its non-blocking flag is not the command's.
  const drain = () => {
    let got = ""; const buffer = Buffer.alloc(65_536);
    try { for (;;) { const size = readSync(filler, buffer); if (!size) break; got += buffer.toString("utf8", 0, size); } } catch { /* empty */ }
    return got.replace(/^x+/, "");
  };
  return { writer, drain, close: () => { closeSync(writer); closeSync(filler); } };
}

function start(url: string, args: string[], stdout: number | "pipe", stderr: number | "pipe") {
  const started = performance.now();
  const child = spawn(process.execPath, args, { cwd: BACKEND, stdio: ["ignore", stdout, stderr],
    env: { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: url } });
  let out = ""; let err = "";
  child.stdout?.on("data", (d) => { out += d; });
  child.stderr?.on("data", (d) => { err += d; });
  const kill = setTimeout(() => child.kill("SIGKILL"), KILL_MS);
  const done = new Promise<string>((resolve) => child.on("close", (code, signal) => {
    clearTimeout(kill);
    resolve(`exit=${code} sig=${signal} ${Math.round(performance.now() - started)}ms out=${JSON.stringify(out)} err=${JSON.stringify(err)}`);
  }));
  return { child, done };
}

async function main() {
  const { isolatedDatabase } = await import(`${BACKEND}/src/test-db.ts`);
  const db = await isolatedDatabase();
  const url: string = db.config.DATABASE_URL;
  try {
    // 1. One full pipe for both streams; the reader starts late. Each start time three times.
    const late = async (from: number) => {
      const pipe = fullPipe();
      const run = start(url, BUILT, pipe.writer, pipe.writer);
      let got = "";
      await sleep(from);
      const poll = setInterval(() => { got += pipe.drain(); }, 5);
      const result = await run.done;
      clearInterval(poll);
      got += pipe.drain();
      pipe.close();
      return `both on one full pipe, read from ${from} ms: ${result} DELIVERED=${JSON.stringify(got)}`;
    };
    for (const from of [900, 1_300, 1_450, 1_600]) console.log((await Promise.all([late(from), late(from)])).join("\n"));

    // 2. The repair: a module loaded before the command, so that esbuild has started before the guards look at the streams.
    for (const [name, args] of [["as committed", []], ["with --import ./src/staff/urgent.ts", ["--import", "./src/staff/urgent.ts"]]] as const) {
      const results = await Promise.all([1, 2, 3].map(async () => {
        const pipe = fullPipe();
        const run = start(url, ["--import", "tsx", ...args, "src/staff/waiting.ts"], pipe.writer, pipe.writer);
        const stop = setTimeout(() => run.child.kill("SIGKILL"), 6_000);
        const result = await run.done;
        clearTimeout(stop); pipe.close();
        return result;
      }));
      console.log(`tsx, both on one full pipe, ${name}:\n  ${results.join("\n  ")}`);
    }

    // 3. A machine ten times slower: the process may run 5 ms of every 50.
    const slow = async () => {
      const run = start(url, BUILT, "pipe", "pipe");
      let ended = false;
      void run.done.then(() => { ended = true; });
      while (!ended) { run.child.kill("SIGSTOP"); await sleep(45); run.child.kill("SIGCONT"); await sleep(5); }
      return run.done;
    };
    for (let i = 0; i < 2; i += 1) console.log(`ten times slower: ${await slow()}`);

    // 4. The process is killed while its query waits for a lock: how long does its session stay?
    const holder = await db.pool.connect();
    try {
      await holder.query("BEGIN; LOCK TABLE reports IN ACCESS EXCLUSIVE MODE");
      const marked = new URL(url);
      marked.searchParams.set("application_name", `h9a_left_${process.pid}`);
      const run = start(marked.href, BUILT, "pipe", "pipe");
      const sessions = async () => (await db.pool.query("SELECT state, wait_event_type FROM pg_stat_activity WHERE application_name = $1",
        [`h9a_left_${process.pid}`])).rows;
      const waits = Date.now() + 5_000;
      while (!(await sessions()).some((row: { wait_event_type: string }) => row.wait_event_type === "Lock")) {
        if (Date.now() > waits) throw new Error("never waited for the lock");
        await sleep(10);
      }
      const from = Date.now();
      run.child.kill("SIGKILL");
      while ((await sessions()).length) await sleep(20);
      console.log(`killed in the lock wait: the session was gone after ${Date.now() - from} ms`);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  } finally {
    await db.close();
  }
}
main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
