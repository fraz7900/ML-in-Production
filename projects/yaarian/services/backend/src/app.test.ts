import { spawn, spawnSync } from "node:child_process";
import net from "node:net";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { buildApp } from "./app.js";

const backendDir = fileURLToPath(new URL("..", import.meta.url));
const entryArgs = ["--import", "tsx", "src/index.ts"];

function listenOnFreePort(): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function portOf(server: net.Server): number {
  const address = server.address();
  if (typeof address !== "object" || address === null) throw new Error("no port");
  return address.port;
}

function closeServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

describe("buildApp", () => {
  it("serves /healthz", async () => {
    const app = buildApp();
    const response = await app.inject("/healthz");
    await app.close();

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ ok: true });
  });

  it("answers a malformed URL with a generic 400", async () => {
    const app = buildApp();
    const response = await app.inject("/bad/%zz?email=a@b.co");
    await app.close();

    expect(response.statusCode).toBe(400);
    expect(response.body).toBe('{"error":"bad_request"}');
  });

  it("answers an unknown route with a generic 404", async () => {
    const app = buildApp();
    const response = await app.inject("/private/secret?email=a@b.co");
    await app.close();

    expect(response.statusCode).toBe(404);
    expect(response.body).toBe('{"error":"not_found"}');
  });

  it("answers a thrown error with a generic 500", async () => {
    const app = buildApp();
    app.get("/boom", async () => {
      throw new Error("leak a@b.co 203.0.113.7");
    });
    const response = await app.inject("/boom?email=a@b.co");
    await app.close();

    expect(response.statusCode).toBe(500);
    expect(response.body).toBe('{"error":"internal"}');
  });

  it("answers hostile thrown values with a generic 500", async () => {
    const app = buildApp();
    app.get("/null", async () => {
      throw null;
    });
    app.get("/probe", async (req) => {
      throw {
        get statusCode(): number {
          throw new Error(req.url);
        },
      };
    });
    app.get("/string-status", async () => {
      throw { statusCode: "400" };
    });

    for (const url of ["/null", "/probe?email=a@b.co", "/string-status"]) {
      const response = await app.inject(url);
      expect(response.statusCode).toBe(500);
      expect(response.body).toBe('{"error":"internal"}');
      expect(response.body).not.toMatch(/probe|email|a@b\.co|Cannot read/);
    }
    await app.close();
  });

  it("answers a thrown 4xx error with a generic 400", async () => {
    const app = buildApp();
    app.get("/client", async () => {
      throw Object.assign(new Error("bad input a@b.co"), { statusCode: 400 });
    });
    const response = await app.inject("/client");
    await app.close();

    expect(response.statusCode).toBe(400);
    expect(response.body).toBe('{"error":"bad_request"}');
  });
});

describe("entry point", () => {
  it("prints only startup_failed when the port is taken", async () => {
    const blocker = await listenOnFreePort();
    try {
      const result = spawnSync(process.execPath, entryArgs, {
        cwd: backendDir,
        env: { ...process.env, PORT: String(portOf(blocker)) },
        encoding: "utf8",
        timeout: 15000,
      });

      expect(result.status).not.toBe(0);
      expect(result.stderr).toMatch(/^startup_failed\n$/);
      expect(result.stdout).toBe("");
    } finally {
      await closeServer(blocker);
    }
  });

  it("starts silently on a free port", async () => {
    const probe = await listenOnFreePort();
    const port = portOf(probe);
    await closeServer(probe);

    const child = spawn(process.execPath, entryArgs, {
      cwd: backendDir,
      env: { ...process.env, PORT: String(port) },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk: Buffer) => (stdout += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    const exited = new Promise((resolve) => child.once("exit", resolve));

    let ready = false;
    for (let i = 0; i < 100 && !ready; i++) {
      try {
        const response = await fetch(`http://127.0.0.1:${port}/healthz`);
        ready = response.status === 200 && (await response.text()) === '{"ok":true}';
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
    }
    child.kill();
    await exited;

    expect(ready).toBe(true);
    expect(stdout).toBe("");
    expect(stderr).toBe("");
  });
});
