// The real program (src/index.ts) and a database that falls silent (every byte swallowed, nothing closed), SIGTERM, 8 stops at once.
// From projects/yaarian: node ../../data/j3e-o/run.mjs script silent ../../data/j3e-o/silent.mjs [limit in s]
// Uses the plain test database (schema public of yaarian_j3eo_test), which the program itself migrates.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { connect, createServer } from "node:net";
import { setTimeout as pause } from "node:timers/promises";

const HERE = new URL(".", import.meta.url).pathname;
const BACKEND = new URL("../../projects/yaarian/services/backend/", import.meta.url).pathname;
const LIMIT = Number(process.argv[2] ?? 40) * 1000;
const DB = `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/${process.env.YAARIAN_TEST_DATABASE}`; // pragma: allowlist secret

async function proxyTo() {
  const proxy = { hole: false };
  proxy.listen = new Promise((resolve) => { proxy.heard = resolve; });
  const all = new Set();
  const server = createServer({ allowHalfOpen: true }, (near) => {
    const far = connect({ port: 5432, host: "127.0.0.1", allowHalfOpen: true });
    for (const one of [near, far]) { all.add(one); one.on("error", () => {}).on("close", () => all.delete(one)); }
    near.on("data", (chunk) => {
      if (proxy.holeAtListen && chunk.includes("LISTEN ")) { proxy.hole = true; proxy.heard(); }
      if (!proxy.hole) far.write(chunk);
    });
    far.on("data", (chunk) => { if (!proxy.hole) near.write(chunk); });
    near.on("end", () => { if (!proxy.hole) far.end(); });
    far.on("end", () => { if (!proxy.hole) near.end(); });
    near.on("close", () => far.destroy());
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  proxy.port = server.address().port;
  proxy.end = () => { server.close(); for (const one of all) one.destroy(); };
  return proxy;
}
let count = 0;
async function stop(name, base) {
  const proxy = await proxyTo();
  const probe = createServer();
  const port = await new Promise((resolve) => probe.listen(0, "127.0.0.1", () => { const at = probe.address().port; probe.close(() => resolve(at)); }));
  const url = new URL(DB);
  url.port = String(proxy.port);
  const child = spawn(process.execPath, ["--import", "tsx", "--import", `${HERE}diag-child.mjs`, ...(base ? ["--import", `${HERE}base-child.mjs`] : []), "src/index.ts"],
    { cwd: BACKEND, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, DEPLOY_ENV: "development", DATABASE_URL: url.href, PORT: String(port) } });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  const exited = new Promise((resolve) => child.on("exit", (code, signal) => resolve(`exit ${code ?? signal}`)));
  try {
    for (let i = 0; !out.includes("commit"); i++) { if (i > 300) throw new Error(`not started ${out}`); await pause(100); }
    const made = await fetch(`http://127.0.0.1:${port}/v1/accounts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
      installId: randomUUID(), handle: `sil_${Date.now().toString(36).slice(-6)}_${count++}`.replace(/\d/g, (d) => "abcdefghij"[d]), clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true }) });
    const { sessionToken } = await made.json();
    if (made.status !== 201) throw new Error(`account ${made.status}`);
    const open = () => new Promise((resolve) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", sessionToken]);
      ws.onopen = () => resolve(true); ws.onerror = () => resolve(false);
    });
    if (name.startsWith("socket open")) { if (!await open()) throw new Error("not opened"); await pause(300); proxy.hole = true; }
    else if (name.startsWith("no socket")) { proxy.hole = true; }
    else if (name.startsWith("in a LISTEN")) { proxy.holeAtListen = true; void open(); await proxy.listen; }
    if (name.includes("12 s")) await pause(12_000);
    const from = performance.now();
    child.kill("SIGTERM");
    const ended = await Promise.race([exited, pause(LIMIT, "STILL RUNNING", { ref: false })]);
    console.log(`${base ? "d4c1ef37" : "head    "} ${name}: ${ended} after ${Math.round(performance.now() - from)} ms; base files ${(out.match(/^BASE /gm) ?? []).length}`);
    for (const line of out.match(/^DIAG.*$/gm) ?? []) console.log(`      ${line}`);
  } finally {
    if (child.exitCode === null) child.kill("SIGKILL"); // this child alone, started here
    proxy.end();
  }
}
const names = ["no socket, silent at once", "socket open, silent 0.3 s before", "in a LISTEN, silent", "no socket, silent 12 s before"];
const ended = await Promise.allSettled([false, true].flatMap((base) => names.map((name) => stop(name, base))));
for (const one of ended) if (one.status === "rejected") console.log("FAILED", one.reason);
process.exit(0);
