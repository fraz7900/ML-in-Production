// F-T-051-891: repairs for the test that start no compiler process beside the command. Five starts each, both streams on one full pipe.
import { execFileSync, spawn } from "node:child_process";
import { closeSync, constants, mkdtempSync, openSync, writeSync } from "node:fs";
import { join } from "node:path";

const ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus";
const BACKEND = `${ROOT}/projects/yaarian/services/backend`;
const SCRATCH = mkdtempSync(`${ROOT}/data/h9a-opus2/repairs-`);
let n = 0;
function once(url: string, args: string[], full: boolean) {
  const path = join(SCRATCH, `pipe${n += 1}`);
  execFileSync("mkfifo", [path]);
  const filler = openSync(path, constants.O_RDWR | constants.O_NONBLOCK);
  const writer = openSync(path, "w");
  if (full) for (const chunk of [Buffer.alloc(4096, "x"), Buffer.from("x")]) {
    try { for (;;) writeSync(filler, chunk); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "EAGAIN") throw error; }
  }
  return new Promise<string>((resolve) => {
    const started = Date.now(); let out = ""; let err = "";
    const child = spawn(process.execPath, args, { cwd: BACKEND, stdio: full ? ["ignore", writer, writer] : ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: url } });
    child.stdout?.on("data", (d) => { out += d; });
    child.stderr?.on("data", (d) => { err += d; });
    const kill = setTimeout(() => child.kill("SIGKILL"), 6_000);
    child.on("close", (code) => { clearTimeout(kill); closeSync(writer); closeSync(filler);
      resolve(`${code === null ? "HUNG" : `exit ${code}`} ${JSON.stringify(out)} ${JSON.stringify(err.slice(0, 200))} ${Date.now() - started}ms`); });
  });
}
// Node's own type stripping; only the endings of the backend's own imports are changed. In the same thread, no other process.
const OWN_TYPES = `data:text/javascript,${encodeURIComponent('import { registerHooks } from "node:module"; registerHooks({ resolve: (name, context, next) => '
  + 'next(/^\\.\\.?\\/.*\\.js$/.test(name) && context.parentURL?.endsWith(".ts") ? name.replace(/js$/, "ts") : name, context) });')}`;

async function main() {
  const { isolatedDatabase } = await import(`${BACKEND}/src/test-db.ts`);
  const db = await isolatedDatabase();
  const url: string = db.config.DATABASE_URL;
  const kinds: [string, string[]][] = [
    ["Node's type stripping", ["--import", OWN_TYPES, "src/staff/waiting.ts"]],
    ["Node's type transform", ["--experimental-transform-types", "--import", OWN_TYPES, "src/staff/waiting.ts"]],
  ];
  try {
    for (const [name, args] of kinds) {
      console.log(`${name}, ordinary pipes: ${await once(url, args, false)}`);
      console.log(`${name}, both on one full pipe:\n  ${(await Promise.all([1, 2, 3, 4, 5].map(() => once(url, args, true)))).join("\n  ")}`);
    }
  } finally {
    await db.close();
  }
}
main().then(() => process.exit(0), (error) => { console.error(error); process.exit(1); });
