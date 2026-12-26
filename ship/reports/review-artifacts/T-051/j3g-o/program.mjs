// The real program: how it ends. From services/backend: node ../../../../data/j3g-O/program.mjs  (all cases at once, under a minute)
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { connect, createServer } from "node:net";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const BACKEND = fileURLToPath(new URL("../../projects/yaarian/services/backend/", import.meta.url));
const DB = "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/yaarian_j3go_test"; // pragma: allowlist secret
const LIMIT = 40_000;
async function proxyTo(silentFromStart) {
  const proxy = { hole: silentFromStart };
  const all = new Set();
  const server = createServer({ allowHalfOpen: true }, (near) => {
    const far = connect({ port: 5432, host: "127.0.0.1", allowHalfOpen: true });
    for (const one of [near, far]) { all.add(one); one.on("error", () => {}).on("close", () => all.delete(one)); }
    near.on("data", (chunk) => { if (!proxy.hole) far.write(chunk); });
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
async function one({ name, fault, silent, socket, second, duringStart }) {
  const proxy = await proxyTo(Boolean(duringStart));
  const probe = createServer();
  const port = await new Promise((resolve) => probe.listen(0, "127.0.0.1", () => { const at = probe.address().port; probe.close(() => resolve(at)); }));
  const url = new URL(DB);
  url.port = String(proxy.port);
  const child = spawn(process.execPath, ["--import", `${HERE}preload.mjs`, "--import", "tsx", "src/index.ts"],
    { cwd: BACKEND, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, INDEX_FAULT: fault ?? "", DEPLOY_ENV: "development", DATABASE_URL: url.href, PORT: String(port) } });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  const exited = new Promise((resolve) => child.once("close", (code, signal) => resolve(`exit ${code ?? signal}`)));
  try {
    if (duringStart) await pause(2_300);
    else for (let i = 0; !out.includes("commit"); i++) { if (i > 300) throw new Error(`not started ${out}`); await pause(100); }
    if (socket) {
      const made = await fetch(`http://127.0.0.1:${port}/v1/accounts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({
        installId: randomUUID(), handle: `prg_${randomUUID().slice(0, 8)}`, clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true }) });
      if (made.status !== 201) throw new Error(`account ${made.status}`);
      const { sessionToken } = await made.json();
      await new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", sessionToken]);
        ws.onopen = resolve; ws.onerror = () => reject(new Error("socket"));
      });
      await pause(300);
    }
    if (silent) proxy.hole = true;
    const from = performance.now();
    child.kill("SIGTERM");
    if (second) { await pause(second); child.kill("SIGTERM"); }
    const ended = await Promise.race([exited, pause(LIMIT, "STILL RUNNING", { ref: false })]);
    console.log(`${name}: ${ended} after ${Math.round(performance.now() - from)} ms | output ${JSON.stringify(out.slice(-160))}`);
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL"); // this child alone, started here
    proxy.end();
  }
}
// The first alone: it makes the tables of the test database, and is the healthy stop without load.
await one({ name: "healthy, alone" });
const results = await Promise.allSettled([
  { name: "healthy, 9 programs at once" },
  { name: "healthy, open events socket", socket: true },
  { name: "silent, no socket", silent: true },
  { name: "silent, open events socket", silent: true, socket: true },
  { name: "close fails, healthy", fault: "closeFails" },
  { name: "close fails, silent", fault: "closeFails", silent: true },
  { name: "error 0.5 s after the close, silent", fault: "errorLate", silent: true },
  { name: "second SIGTERM after 0.5 s, silent", silent: true, second: 500 },
  { name: "stop during the start (database silent)", duringStart: true },
].map(one));
for (const r of results) if (r.status === "rejected") console.log("FAILED", r.reason);
process.exit(0);
