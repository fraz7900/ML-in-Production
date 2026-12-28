import { execFileSync, spawn, spawnSync, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { readConfig } from "./config.js";
import { skipDbTests } from "./test-db.js";

const backend = fileURLToPath(new URL("../", import.meta.url));
const database = `yaarian_built_${randomBytes(12).toString("hex")}`;

function databaseUrl(name: string): string {
  const url = new URL(readConfig().DATABASE_URL);
  url.search = "";
  url.pathname = `/${name}`;
  return url.href;
}

async function freePort(): Promise<number> {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  server.close();
  if (address === null || typeof address === "string") throw new Error("no port");
  return address.port;
}

async function healthy(base: string, child: ChildProcess): Promise<boolean> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline && child.exitCode === null) {
    if (await fetch(`${base}/healthz`).then((reply) => reply.ok, () => false)) return true;
    await delay(100);
  }
  return false;
}

// A process space of its own, where the server is process 1 as in a container. Some machines do not allow it unprivileged.
const OWN_SPACE = ["--user", "--map-root-user", "--pid", "--fork", "--kill-child"];
function ownSpaceAllowed(): boolean {
  try {
    execFileSync("unshare", [...OWN_SPACE, "true"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(skipDbTests)("the built server", () => {
  const admin = new Client({ connectionString: databaseUrl("postgres"), connectionTimeoutMillis: 2500 });
  let connected = false;
  let empty = "";
  let child: ChildProcess | undefined;

  beforeAll(async () => {
    await mkdir(join(backend, "dist"), { recursive: true });
    await writeFile(join(backend, "dist/left-over.js"), "// of an earlier build\n");
    execFileSync("npm", ["run", "build:server"], { cwd: backend, stdio: "pipe" });
    empty = await mkdtemp(join(tmpdir(), "yaarian-built-"));
    await admin.connect();
    connected = true;
    await admin.query(`CREATE DATABASE "${database}"`);
  }, 120_000);

  afterAll(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const gone = once(child, "exit");
      child.kill("SIGKILL");
      await gone;
    }
    // A client that never connected (the build failed first) answers no question, ever.
    if (connected) {
      await admin.query("SET statement_timeout = '5min'");
      await admin.query(`DROP DATABASE IF EXISTS "${database}"`);
      await admin.end();
    }
    if (empty) await rm(empty, { recursive: true });
    // DROP DATABASE waits for a checkpoint. It took up to 620 s, but that was measured on the slow local server only, which
    // the tests no longer use, and GitHub's whole job has 30 minutes. One that hangs is ended by the server after 5
    // minutes, and by this limit a minute later if the server says nothing; both make the run red.
  }, 6 * 60_000);

  it("holds no test, test helper or seed file", async () => {
    const files = await readdir(join(backend, "dist"), { recursive: true });
    expect(files).toContain("index.js");
    expect(files).not.toContain("left-over.js");
    expect(files.filter((file) => /\.test\.|(^|\/)test-|harness|fixtures|lock-sites|seed|\.ts$/.test(file))).toEqual([]);
  });

  it("prints usage and exits 1 when the built erase command gets a wrong word", () => {
    const result = spawnSync(process.execPath, [join(backend, "dist/safety/erase/main.js"), "bogus"], {
      cwd: empty, encoding: "utf8", timeout: 10_000,
    });
    expect(result).toMatchObject({ status: 1, stdout: "usage: erase check | dry-run | go-on [--yes]\n" });
  });

  it("starts with node alone in an empty folder, applies every migration and closes on SIGTERM", async () => {
    const port = await freePort();
    child = spawn(process.execPath, [join(backend, "dist/index.js")], {
      cwd: empty,
      env: { DEPLOY_ENV: "test", DATABASE_URL: databaseUrl(database), REDIS_URL: readConfig().REDIS_URL, PORT: String(port) },
      stdio: "ignore",
    });
    expect(await healthy(`http://127.0.0.1:${port}`, child)).toBe(true);

    const client = new Client({ connectionString: databaseUrl(database) });
    await client.connect();
    const { rows } = await client.query<{ filename: string }>("SELECT filename FROM schema_migrations ORDER BY filename");
    await client.end();
    expect(rows.map((row) => row.filename)).toEqual((await readdir(join(backend, "migrations"))).sort());

    // A look first, so that its database connection is open when the server is told to stop.
    expect((await fetch(`http://127.0.0.1:${port}/readyz`)).status).toBe(200);
    const exit = once(child, "exit", { signal: AbortSignal.timeout(8_000) });
    child.kill("SIGTERM");
    expect(await exit).toEqual([0, null]);
  }, 30_000);

  async function refused(port: number): Promise<boolean> {
    const probe = connect(port, "127.0.0.1");
    return new Promise((resolve) => {
      probe.once("connect", () => { probe.destroy(); resolve(false); });
      probe.once("error", () => resolve(true));
    });
  }

  // F-T-051-31: only the ordinary close lets an open request finish; the handler of the start would cut it, with code 0 too.
  it("still answers a request that is open at the SIGTERM", async () => {
    const port = await freePort();
    child = spawn(process.execPath, [join(backend, "dist/index.js")], {
      cwd: empty, stdio: "ignore",
      env: { DEPLOY_ENV: "test", DATABASE_URL: databaseUrl(database), REDIS_URL: readConfig().REDIS_URL, PORT: String(port) },
    });
    expect(await healthy(`http://127.0.0.1:${port}`, child)).toBe(true);

    const socket = connect(port, "127.0.0.1");
    let answer = "";
    socket.setEncoding("utf8").on("data", (chunk: string) => { answer += chunk; }).on("error", () => undefined);
    const ended = once(socket, "close", { signal: AbortSignal.timeout(8_000) });
    // "100 Continue" says that the server has the request; its body stays away until the close has begun.
    socket.write("POST /v1/accounts HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n"
      + "Content-Length: 2\r\nExpect: 100-continue\r\nConnection: close\r\n\r\n");
    await expect.poll(() => answer).toContain("100 Continue");
    const exit = once(child, "exit", { signal: AbortSignal.timeout(8_000) });
    child.kill("SIGTERM");
    await expect.poll(() => refused(port)).toBe(true);
    socket.write("{}");
    await ended;
    expect(answer).toContain("HTTP/1.1 400");
    expect(await exit).toEqual([0, null]);
  }, 30_000);

  // The start is held by a "database" that accepts the connection and says nothing.
  async function stopWhileStarting(asProcess1: boolean): Promise<void> {
    const sockets: Socket[] = [];
    const mute = createServer((socket) => { sockets.push(socket.on("error", () => undefined)); }).listen(0, "127.0.0.1");
    await once(mute, "listening");
    const url = new URL(databaseUrl(database));
    const address = mute.address();
    url.port = String(typeof address === "object" && address ? address.port : 0);
    const held = once(mute, "connection", { signal: AbortSignal.timeout(8_000) });
    const server = [join(backend, "dist/index.js")];
    const [command, args] = asProcess1 ? ["unshare", [...OWN_SPACE, process.execPath, ...server]] : [process.execPath, server];
    child = spawn(command, args, {
      cwd: empty, stdio: "ignore",
      env: { DEPLOY_ENV: "test", DATABASE_URL: url.href, REDIS_URL: readConfig().REDIS_URL, PORT: String(await freePort()) },
    });
    const exit = once(child, "exit", { signal: AbortSignal.timeout(8_000) });
    try {
      await held;
      const pid = asProcess1
        ? Number((await readFile(`/proc/${child.pid}/task/${child.pid}/children`, "utf8")).trim()) : child.pid!;
      const told = performance.now();
      process.kill(pid, "SIGTERM");
      expect(await exit).toEqual([0, null]);
      expect(performance.now() - told).toBeLessThan(1_500);
    } finally {
      for (const socket of sockets) socket.destroy();
      mute.close();
    }
  }

  it("ends soon on SIGTERM while it starts", () => stopWhileStarting(false), 30_000);

  it.skipIf(!ownSpaceAllowed())("ends soon on SIGTERM while it starts, also as process 1", () => stopWhileStarting(true), 30_000);
});
