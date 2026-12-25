// The unchanged scripts/e2e-deletion-app.ts with one half broken, one run after the other; then the app's unit test (F-T-052-191).
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
const here = new URL(".", import.meta.url).pathname;
const root = new URL("../../../projects/yaarian/", import.meta.url).pathname;
const LOG = `${here}../logs/e2e-loaded.log`;
const loaded = () => existsSync(LOG) ? readFileSync(LOG, "utf8").trim().split("\n").length : 0;
const words = (out) => [...new Set([...out.matchAll(/^\s*● (.*)$/gm)].map(([, title]) => title.slice(0, 130)))];
for (const fault of ["server-never-again", "server-end-never-tries", "server-old-app-refused", "app-no-second-question", "app-401-ends-the-doubt"]) {
  const before = loaded(); const from = Date.now();
  const run = spawnSync(process.execPath, ["--import", "tsx", "--import", `${here}e2e-preload.mjs`, "scripts/e2e-deletion-app.ts"],
    { cwd: root, encoding: "utf8", timeout: 150_000, maxBuffer: 32 * 1024 * 1024, env: { ...process.env, E2E_FAULT: fault } });
  const out = run.stdout + run.stderr;
  console.log(JSON.stringify({ fault, loadedNow: loaded() - before, exit: run.status, signal: run.signal, seconds: Math.round((Date.now() - from) / 1000), tests: /Tests: .*/.exec(out)?.[0], red: words(out) }));
}
for (const on of ["0", "1"]) {
  const run = spawnSync(process.execPath, [`${root}node_modules/jest/bin/jest.js`, "--config", `${here}spoken.jest.config.cjs`, "--runInBand", "__tests__/deleteScreen"],
    { cwd: `${root}apps/mobile`, encoding: "utf8", timeout: 120_000, env: { ...process.env, SPOKEN_FAULT: on } });
  const out = run.stdout + run.stderr;
  console.log(JSON.stringify({ spokenFault: on, loaded: out.includes("LOADED useSpoken"), exit: run.status, tests: /Tests: .*/.exec(out)?.[0], red: words(out) }));
}
