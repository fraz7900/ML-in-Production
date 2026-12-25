import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { createServer } from "node:net";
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

describe.skipIf(skipDbTests)("the built server", () => {
  const admin = new Client({ connectionString: databaseUrl("postgres"), connectionTimeoutMillis: 2500 });
  let empty = "";
  let child: ChildProcess | undefined;

  beforeAll(async () => {
    await rm(join(backend, "dist"), { recursive: true, force: true });
    execFileSync("npm", ["run", "build:server"], { cwd: backend, stdio: "pipe" });
    empty = await mkdtemp(join(tmpdir(), "yaarian-built-"));
    await admin.connect();
    await admin.query(`CREATE DATABASE "${database}"`);
  }, 120_000);

  afterAll(async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const gone = once(child, "exit");
      child.kill("SIGKILL");
      await gone;
    }
    await admin.query(`DROP DATABASE IF EXISTS "${database}"`);
    await admin.end();
    if (empty) await rm(empty, { recursive: true });
  }, 60_000); // dropping a database can take long while other suites load the server

  it("holds no test, test helper or seed file", async () => {
    const files = await readdir(join(backend, "dist"), { recursive: true });
    expect(files).toContain("index.js");
    expect(files.filter((file) => /\.test\.|(^|\/)test-|harness|fixtures|lock-sites|seed|\.ts$/.test(file))).toEqual([]);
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

    const exit = once(child, "exit", { signal: AbortSignal.timeout(8_000) });
    child.kill("SIGTERM");
    expect(await exit).toEqual([0, null]);
  }, 30_000);
});
