// From the worktree root: node data/s4-4i-opus-r2/other-tests.mjs <name> ...   Repository test files in a clean environment (no PHONE_TEST_*), 55 s each.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const here = fileURLToPath(new URL("./", import.meta.url)), project = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
mkdirSync(join(here, "t"), { recursive: true });
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("PHONE_TEST_") && k !== "YAARIAN_E2E_BASE_URL"));
await Promise.all(process.argv.slice(2).map((name) => new Promise((done) => {
  const from = performance.now();
  // Absolute, so that the pretend docker of the tests is always found first; without a folder below, or the socket of tsx is too long.
  const child = spawn(process.execPath, ["--import", "tsx", "--test", "--test-reporter=spec", `scripts/${name}.test.ts`], {
    cwd: project, detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...env, TMPDIR: here.slice(0, -1), TSX_DISABLE_CACHE: "1" },
  });
  let out = "";
  child.stdout.on("data", (c) => (out += c)); child.stderr.on("data", (c) => (out += c));
  const timer = setTimeout(() => { out += "\nTIME IS UP\n"; process.kill(-child.pid, "SIGKILL"); }, 55_000);
  child.once("close", (code) => {
    clearTimeout(timer);
    writeFileSync(join(here, `log-${name}.txt`), out);
    const n = (word) => new RegExp(`^ℹ ${word} (\\d+)`, "m").exec(out)?.[1] ?? "?";
    const failed = [...new Set([...out.matchAll(/^\s*✖ (.+?) \(/gm)].map((m) => m[1]))];
    console.log(`${name}: code ${code}, pass ${n("pass")}, fail ${n("fail")}, ${Math.round((performance.now() - from) / 1000)} s${out.includes("TIME IS UP") ? ", TIME IS UP" : ""} ${JSON.stringify(failed)}`);
    done();
  });
})));
