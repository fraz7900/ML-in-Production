// T-051 H1d review: the image once, locked down, on a database of its own. Usage: node run-once.mjs <image>
import { execFileSync, spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createRequire } from "node:module";
import { createServer, connect } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const require = createRequire(new URL("../../projects/yaarian/services/backend/package.json", import.meta.url));
const { Client } = require("pg");
const image = process.argv[2];
const id = randomBytes(6).toString("hex");
const database = `yaarian_h1dr_${id}`;
const url = (name) => `postgresql://yaarian:yaarian_dev_only@127.0.0.1:5432/${name}`; // pragma: allowlist secret
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
async function freePort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address();
  probe.close();
  return port;
}
async function start(label) {
  const port = await freePort();
  const name = `yaarian-h1dr-${label}-${id}`;
  const child = spawn("docker", ["run", "--rm", "--pull", "never", "--name", name, "--network", "host", "--read-only",
    "--cap-drop", "ALL", "--security-opt", "no-new-privileges", "--memory", "512m", "--memory-swap", "512m",
    "-e", "DEPLOY_ENV=development", "-e", `DATABASE_URL=${url(database)}`, "-e", "REDIS_URL=redis://127.0.0.1:6379/9",
    "-e", `PORT=${port}`, image], { stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  const exited = once(child, "exit");
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100 && child.exitCode === null; i += 1) {
    if (await fetch(`${base}/healthz`).then((r) => r.ok, () => false)) break;
    await delay(100);
  }
  return { base, port, name, exited, output: () => out };
}
async function stop(server, label, seconds) {
  const began = Date.now();
  docker("stop", "--time", String(seconds), server.name);
  const [code] = await server.exited;
  console.log(`${label}: docker run exit ${code}, stop took ${Date.now() - began} ms`);
}

const admin = new Client({ connectionString: url("postgres"), connectionTimeoutMillis: 2500 });
await admin.connect();
try {
  await admin.query(`CREATE DATABASE "${database}"`);
  try {
    const idle = await start("idle");
    for (const path of ["/healthz", "/readyz"]) {
      const reply = await fetch(idle.base + path);
      console.log(path, reply.status, (await reply.text()).slice(0, 100));
    }
    const body = { installId: randomUUID(), handle: "ReviewPerson", clientVersion: "1.0.0", declaredAdult: true, acceptedTermsVersion: "2026-12-01" };
    const reply = await fetch(`${idle.base}/v1/accounts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    console.log("POST /v1/accounts", reply.status, Object.keys(await reply.json()).join(","));
    console.log("limits", docker("inspect", "--format",
      "ro={{.HostConfig.ReadonlyRootfs}} cap={{.HostConfig.CapDrop}} sec={{.HostConfig.SecurityOpt}} mem={{.HostConfig.Memory}} user={{.Config.User}}", idle.name));
    console.log("process 1", docker("exec", idle.name, "cat", "/proc/1/cmdline").replaceAll("\0", " "),
      docker("exec", idle.name, "grep", "-E", "^(Uid|CapEff|NoNewPrivs|VmRSS)", "/proc/1/status").replace(/\s+/g, " "));
    try {
      docker("exec", idle.name, "touch", "/app/x");
      console.log("WRITABLE");
    } catch { console.log("touch /app/x refused"); }
    console.log("output lines", idle.output().split("\n").filter(Boolean).length);
    await stop(idle, "idle", 20);

    // A client that sent half of a request body and says nothing more: what the README calls "never ends for good".
    const held = await start("held");
    const socket = connect(held.port, "127.0.0.1");
    socket.on("error", () => undefined);
    socket.write("POST /v1/accounts HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\nContent-Length: 20\r\n\r\n{");
    await delay(500);
    await stop(held, "half a body open, 10 s allowed", 10);
    socket.destroy();
  } finally {
    await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`);
    console.log("database dropped");
  }
} finally {
  await admin.end();
}
