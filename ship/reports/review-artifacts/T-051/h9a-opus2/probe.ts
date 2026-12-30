// T-051 H9a round 2 probes against the BUILT command (dist/staff/waiting.js). Three at a time, about 30 s in all.
// From services/backend: DATABASE_URL=... YAARIAN_TEST_DATABASE=yaarian_t051h9a_o2_test node --import tsx <this file>
import { execFileSync, spawn, spawnSync, type StdioOptions } from "node:child_process";
import { closeSync, constants, mkdtempSync, openSync, readFileSync, readSync, writeSync } from "node:fs";
import net from "node:net";
import { join } from "node:path";

const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const BACKEND = `${ROOT}/projects/yaarian/services/backend`;
const SCRATCH = mkdtempSync(`${ROOT}/data/h9a-opus2/run-`);
const FULL_PIPE = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/h9a-astra/full-pipe.py";
const LIMIT_MS = 14_000;

interface Ran { code: number | null; signal: string | null; ms: number; out: string; err: string; hung: boolean }
interface How { args?: string[]; stdio?: StdioOptions; node?: string[]; env?: Record<string, string>; shell?: string }
function run(url: string, how: How = {}): Promise<Ran> {
  return new Promise((resolve) => {
    const started = Date.now();
    const env = { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: url, ...how.env };
    const child = how.shell
      ? spawn("bash", ["-c", how.shell], { cwd: BACKEND, env, stdio: how.stdio ?? ["ignore", "pipe", "pipe"] })
      : spawn(process.execPath, [...how.node ?? [], "dist/staff/waiting.js", ...how.args ?? []],
        { cwd: BACKEND, env, stdio: how.stdio ?? ["ignore", "pipe", "pipe"] });
    let out = ""; let err = ""; let hung = false;
    child.stdout?.on("data", (d) => { out += d; });
    child.stderr?.on("data", (d) => { err += d; });
    const kill = setTimeout(() => { hung = true; child.kill("SIGKILL"); }, LIMIT_MS);
    child.on("close", (code, signal) => { clearTimeout(kill); resolve({ code, signal, ms: Date.now() - started, out, err, hung }); });
  });
}

let pipes = 0;
function fullPipe() {
  const path = join(SCRATCH, `pipe${pipes += 1}`);
  execFileSync("mkfifo", [path]);
  const filler = openSync(path, constants.O_RDWR | constants.O_NONBLOCK);
  const writer = openSync(path, "w");
  for (const chunk of [Buffer.alloc(4096, "x"), Buffer.from("x")]) {
    try { for (;;) writeSync(filler, chunk); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EAGAIN") throw error; }
  }
  const drain = () => {
    let text = "";
    const buffer = Buffer.alloc(65_536);
    try { for (;;) { const n = readSync(filler, buffer); if (!n) break; text += buffer.toString("utf8", 0, n); } } catch { /* empty */ }
    return text.replace(/^x+/, "");
  };
  return { writer, drain, close: () => { closeSync(writer); closeSync(filler); } };
}

async function main() {
  const { isolatedDatabase } = await import(`${BACKEND}/src/test-db.ts`);
  const db = await isolatedDatabase();
  const url: string = db.config.DATABASE_URL;
  const preload = (code: string) => ["--import", `data:text/javascript,${encodeURIComponent(code)}`];
  const lines: string[] = [];
  const show = (name: string, r: Ran, more = "") => lines.push(`${name.padEnd(46)} exit=${r.code} sig=${r.signal} ${r.ms}ms hung=${r.hung} `
    + `out=${JSON.stringify(r.out.slice(0, 200))} err=${JSON.stringify(r.err.slice(0, 200))} ${more}`);
  const simple = (name: string, how: How, to = url) => async () => show(name, await run(to, how));
  const nearFull = (kind: string, before: number) => async () => {
    const file = join(SCRATCH, `near-${before}`);
    writeSync(openSync(file, "w"), "p".repeat(before));
    const r = await run(url, { shell: `ulimit -f 1; exec node dist/staff/waiting.js >> ${file}` });
    show(`file size limit 1024, ${before} there (${kind})`, r, `FILE TAIL=${JSON.stringify(readFileSync(file, "utf8").slice(before))}`);
  };
  const late = (name: string, both: boolean, afterMs: number) => async () => {
    const pipe = fullPipe();
    let got = "";
    const timer = setInterval(() => { got += pipe.drain(); }, 20_000);
    setTimeout(() => { const poll = setInterval(() => { got += pipe.drain(); }, 5); setTimeout(() => clearInterval(poll), 6_000); }, afterMs);
    const r = await run(url, { stdio: ["ignore", pipe.writer, both ? pipe.writer : "pipe"] });
    clearInterval(timer);
    got += pipe.drain();
    show(name, r, `PIPE=${JSON.stringify(got)}`);
    pipe.close();
  };
  try {
    const cases: (() => Promise<void>)[] = [
      simple("plain", {}),
      simple("usage", { args: ["x"] }),
      simple("stdout closed (>&-)", { shell: "exec node dist/staff/waiting.js >&-" }),
      simple("stdout read only", { shell: "exec node dist/staff/waiting.js 1</dev/null" }),
      simple("stdout and stderr closed", { shell: "exec node dist/staff/waiting.js >&- 2>&-" }),
      nearFull("part of the line fits", 1_000),
      nearFull("nothing fits", 1_024),
      async () => {
        const pipe = fullPipe();
        show("full pipe, both streams", await run(url, { stdio: ["ignore", pipe.writer, pipe.writer] }), `PIPE=${JSON.stringify(pipe.drain())}`);
        pipe.close();
      },
      async () => {
        const pipe = fullPipe();
        show("full pipe, usage word on both", await run(url, { args: ["x"], stdio: ["ignore", pipe.writer, pipe.writer] }), `PIPE=${JSON.stringify(pipe.drain())}`);
        pipe.close();
      },
      late("full pipe, both, read from 700 ms", true, 700),
      late("full pipe, both, read from 1350 ms", true, 1_350),
      late("full pipe, stdout only, read from 700 ms", false, 700),
      simple("module load rejects", { node: preload("import { registerHooks } from 'node:module'; registerHooks({ load(u, c, n) { if (u.endsWith('/config.js')) throw new Error('MARKED_LOAD'); return n(u, c); } });") }),
      simple("module load throws late, in a timer", { node: preload("setTimeout(() => { throw new Error('MARKED_TIMER'); }, 30);") }),
      simple("module load warns", { node: preload("setTimeout(() => process.emitWarning('MARKED_WARNING'), 30);") }),
      simple("NODE_EXTRA_CA_CERTS missing file", { env: { NODE_EXTRA_CA_CERTS: "/marked/ca.pem" } }),
      simple("NODE_OPTIONS=--throw-deprecation, sslmode", { node: ["--throw-deprecation"] }, `${url}&sslmode=require`),
      async () => {
        const ran = spawnSync("python3", [FULL_PIPE], { cwd: BACKEND, encoding: "utf8", env: { ...process.env, DATABASE_URL: url } });
        lines.push(`Astra's full-pipe.py: exit=${ran.status} ${ran.stderr.slice(-300)}`);
      },
    ];
    const queue = [...cases];
    await Promise.all(Array.from({ length: 3 }, async () => { for (let next = queue.shift(); next; next = queue.shift()) await next(); }));
    console.log(lines.join("\n"));
  } finally {
    await db.close();
  }
}

main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
