// From the worktree root: node data/s4-4i-opus-r1/own-tests.mjs [folder of scripts]   Two test files at a time, 100 s for each; prints one line per file.
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
const here = fileURLToPath(new URL("./", import.meta.url));
const project = fileURLToPath(new URL("../../projects/yaarian/", import.meta.url));
const files = process.argv.slice(2);
const names = files.length ? files : ["phone-call-test", "phone-test-gate", "phone-test-cleanup", "phone-test-gaps", "phone-test-more", "phone-test-recovery", "phone-test-before-phones", "phone-test-real-shell"];
const tmp = join(here, "t");
mkdirSync(tmp, { recursive: true });
const one = (name) => new Promise((done) => {
  const from = performance.now();
  const child = spawn(process.execPath, ["--import", "tsx", "--test", "--test-reporter=spec", `scripts/${name}.test.ts`], {
    cwd: project, detached: true, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, TMPDIR: tmp, TSX_DISABLE_CACHE: "1", PHONE_TEST_LOCK_FILE: join(tmp, `${name}.lock`), PHONE_TEST_OWNER_FILE: join(tmp, `${name}.owner`) },
  });
  let out = "";
  child.stdout.on("data", (c) => (out += c));
  child.stderr.on("data", (c) => (out += c));
  const timer = setTimeout(() => { out += "\nTIME IS UP\n"; process.kill(-child.pid, "SIGKILL"); }, 100_000);
  child.once("close", (code) => {
    clearTimeout(timer);
    writeFileSync(join(here, `log-${name}.txt`), out);
    const n = (word) => Number(new RegExp(`^ℹ ${word} (\\d+)`, "m").exec(out)?.[1] ?? -1);
    const failed = [...new Set([...out.matchAll(/^\s*✖ (.+?) \(/gm)].map((m) => m[1]))];
    console.log(`${name}: code ${code}, pass ${n("pass")}, fail ${n("fail")}, ${Math.round((performance.now() - from) / 1000)} s ${out.includes("TIME IS UP") ? "TIME IS UP" : ""} ${JSON.stringify(failed)}`);
    done();
  });
});
const queue = [...names];
await Promise.all([0, 1].map(async () => { while (queue.length) await one(queue.shift()); }));
