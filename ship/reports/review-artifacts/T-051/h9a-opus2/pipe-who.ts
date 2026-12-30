// Who makes the pipe blocking again in a tsx-started run? Timeline of the pipe's O_NONBLOCK flag and of every child of every thread.
// The usage word needs no database. stdout and stderr on one EMPTY pipe that nobody reads, so nothing hangs. About 3 s.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, constants, mkdtempSync, openSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const BACKEND = `${ROOT}/projects/yaarian/services/backend`;
const SCRATCH = mkdtempSync(`${ROOT}/data/h9a-opus2/who-`);
const text = (path: string) => { try { return readFileSync(path, "utf8"); } catch { return ""; } };
const list = (path: string) => { try { return readdirSync(path); } catch { return []; } };

function once(name: string, args: string[]) {
  const path = join(SCRATCH, name);
  execFileSync("mkfifo", [path]);
  const both = openSync(path, constants.O_RDWR | constants.O_NONBLOCK);
  const writer = openSync(path, "w");
  return new Promise<void>((resolve) => {
    const started = performance.now();
    // Away address: the command loads all its modules, fails to connect, says look_failed.
    const child = spawn(process.execPath, args, { cwd: BACKEND, stdio: ["ignore", writer, writer],
      env: { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: "postgresql://u:p@127.0.0.1:1/x" } }); // pragma: allowlist secret
    let last = "";
    const seen: string[] = [];
    let polling = true;
    const poll = () => {
      const flags = /flags:\s+(\d+)/.exec(text(`/proc/${child.pid}/fdinfo/1`))?.[1];
      const children = list(`/proc/${child.pid}/task`).flatMap((tid) => text(`/proc/${child.pid}/task/${tid}/children`).trim().split(" "))
        .filter(Boolean).map((pid) => text(`/proc/${pid}/cmdline`).split("\0")[0]!.split("/").slice(-3).join("/"));
      if (flags) {
        const now = `nonblocking=${(parseInt(flags, 8) & constants.O_NONBLOCK) !== 0} children=[${children.join()}]`;
        if (now !== last) seen.push(`  ${Math.round(performance.now() - started)} ms ${now}`);
        last = now;
      }
      if (polling) setImmediate(poll);
    };
    poll();
    child.on("close", (code) => {
      polling = false;
      console.log(`${name}: exit=${code} ${Math.round(performance.now() - started)} ms\n${seen.join("\n")}`);
      closeSync(writer); closeSync(both);
      resolve();
    });
  });
}

await once("built", ["dist/staff/waiting.js"]);
await once("tsx-1", ["--import", "tsx", "src/staff/waiting.ts"]);
await once("tsx-2", ["--import", "tsx", "src/staff/waiting.ts"]);
