// F-T-051-891: tsx with both streams on one full pipe, once with the usual cache and once with an empty one. Which start hangs,
// was a child process started, and did the pipe turn blocking? Needs no database: the address is refused, the word is said.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, constants, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, writeSync } from "node:fs";
import { join } from "node:path";

const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus";
const BACKEND = `${ROOT}/projects/yaarian/services/backend`;
const SCRATCH = mkdtempSync(`${ROOT}/data/h9a-opus3/who-`);
const text = (path: string) => { try { return readFileSync(path, "utf8"); } catch { return ""; } };
const list = (path: string) => { try { return readdirSync(path); } catch { return []; } };
const NO_CHILD = ["--experimental-transform-types", "--import", `data:text/javascript,${encodeURIComponent(
  'import { registerHooks } from "node:module"; registerHooks({ resolve: (name, context, next) => '
  + 'next(/^\\.\\.?\\/.*\\.js$/.test(name) && context.parentURL?.endsWith(".ts") ? name.replace(/js$/, "ts") : name, context) });')}`];

function once(name: string, args: string[], extra: Record<string, string>) {
  const path = join(SCRATCH, name.replaceAll(" ", "-"));
  execFileSync("mkfifo", [path]);
  const filler = openSync(path, constants.O_RDWR | constants.O_NONBLOCK);
  const writer = openSync(path, "w");
  for (const chunk of [Buffer.alloc(4096, "x"), Buffer.from("x")]) {
    try { for (;;) writeSync(filler, chunk); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EAGAIN") throw error; }
  }
  return new Promise<void>((resolve) => {
    const started = performance.now();
    const child = spawn(process.execPath, args, { cwd: BACKEND, stdio: ["ignore", writer, writer],
      env: { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: "postgresql://u:p@127.0.0.1:1/x", ...extra } }); // pragma: allowlist secret
    const children = new Set<string>(); const flags: string[] = [];
    const poll = setInterval(() => {
      for (const tid of list(`/proc/${child.pid}/task`)) {
        for (const pid of text(`/proc/${child.pid}/task/${tid}/children`).trim().split(" ").filter(Boolean)) {
          children.add(text(`/proc/${pid}/cmdline`).split("\0")[0]!.split("/").slice(-2).join("/"));
        }
      }
      const now = /flags:\s+(\d+)/.exec(text(`/proc/${child.pid}/fdinfo/1`))?.[1];
      const state = now && ((parseInt(now, 8) & constants.O_NONBLOCK) ? "nonblocking" : "blocking");
      if (state && flags.at(-1) !== state) flags.push(state);
    }, 2);
    const kill = setTimeout(() => child.kill("SIGKILL"), 6_000);
    child.on("close", (code) => {
      clearInterval(poll); clearTimeout(kill); closeSync(writer); closeSync(filler);
      console.log(`${name}: ${code === null ? "HUNG" : `exit ${code}`} ${Math.round(performance.now() - started)}ms children=[${[...children]}] pipe=${flags.join(">")}`);
      resolve();
    });
  });
}
const cold = (n: number) => { const dir = join(SCRATCH, `cold${n}`); mkdirSync(dir); return { TMPDIR: dir }; };
const entry = "src/staff/waiting.ts";
void Promise.all([1, 2, 3].flatMap((i) => [
  once(`tsx usual cache ${i}`, ["--import", "tsx", entry], {}),
  once(`tsx empty cache ${i}`, ["--import", "tsx", entry], cold(i)),
  once(`tsx cache off ${i}`, ["--import", "tsx", entry], { TSX_DISABLE_CACHE: "1" }),
  once(`NO_CHILD ${i}`, [...NO_CHILD, entry], cold(i + 10)),
  once(`built ${i}`, ["dist/staff/waiting.js"], {}),
]));
