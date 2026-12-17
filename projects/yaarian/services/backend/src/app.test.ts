import { Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";

const LEAK = /jane|203\.0\.113|198\.51\.100|\?email|https?:\/\/|127\.0\.0\.1|"stack"|\n\s+at |hostname|"pid"/;

function capture() {
  const chunks: string[] = [];
  const logStream = new Writable({
    write(chunk, _encoding, callback) {
      chunks.push(chunk.toString());
      callback();
    },
  });
  return { logStream, logs: () => chunks.join("") };
}

describe("buildApp logging", () => {
  it("serves /healthz without logging IP, query, or hostname", async () => {
    const { logStream, logs } = capture();
    const app = buildApp({ logStream });

    const response = await app.inject({
      method: "GET",
      url: "/healthz?name=Jane",
      remoteAddress: "192.0.2.15",
    });
    await app.close();

    expect(response.json()).toEqual({ ok: true });
    const text = logs();
    expect(text.length).toBeGreaterThan(0);
    for (const forbidden of ["192.0.2.15", "Jane", "remoteAddress", "hostname", "?name="]) {
      expect(text).not.toContain(forbidden);
    }
    expect(text).toContain('"route":"/healthz"');
    expect(text).toMatch(/"durationMs":\d+/);
  });

  it("logs unknown routes without the URL, query, or IP", async () => {
    const { logStream, logs } = capture();
    const app = buildApp({ logStream });

    const response = await app.inject({
      method: "GET",
      url: "/private/secret?email=jane@example.org&ip=203.0.113.7",
      remoteAddress: "198.51.100.9",
    });
    await app.close();

    expect(response.statusCode).toBe(404);
    const text = logs();
    for (const forbidden of [
      "jane@example.org",
      "203.0.113.7",
      "198.51.100.9",
      "/private",
      "secret",
      "?email",
      "hostname",
      '"pid"',
    ]) {
      expect(text).not.toContain(forbidden);
    }
    expect(text).toContain('"route":"unknown"');
    expect(text).toContain('"statusCode":404');
    expect(text).not.toMatch(LEAK);
  });

  it("logs errors without the message, URL, or query", async () => {
    const { logStream, logs } = capture();
    const app = buildApp({ logStream });
    app.get("/boom", async () => {
      throw new Error("leak jane@example.org 203.0.113.7");
    });
    await app.ready();

    const response = await app.inject({ method: "GET", url: "/boom?email=jane@example.org" });
    await app.close();

    expect(response.statusCode).toBe(500);
    const text = logs();
    for (const forbidden of ["jane@example.org", "203.0.113.7", "?email"]) {
      expect(text).not.toContain(forbidden);
    }
    expect(text).toContain('"code":"internal_error"');
    expect(text).toContain('"route":"/boom"');
  });

  it("logs nothing user-derived when a handler throws after replying", async () => {
    const { logStream, logs } = capture();
    const app = buildApp({ logStream });
    app.get("/late", async (req, reply) => {
      await reply.send({ ok: true });
      throw new Error("leak " + req.url);
    });
    await app.ready();

    await app.inject({ method: "GET", url: "/late?email=jane@example.org" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    await app.close();

    expect(logs()).not.toMatch(LEAK);
  });

  it("does not log an attacker-controlled error name", async () => {
    const { logStream, logs } = capture();
    const app = buildApp({ logStream });
    app.get("/named", async () => {
      const err = new Error("x");
      err.name = "jane@example.org";
      throw err;
    });
    await app.ready();

    const response = await app.inject({ method: "GET", url: "/named" });
    await app.close();

    expect(response.statusCode).toBe(500);
    expect(logs()).toContain('"code":"internal_error"');
    expect(logs()).not.toMatch(LEAK);
  });

  it("logs startup and shutdown without any address", async () => {
    const { logStream, logs } = capture();
    const app = buildApp({ logStream });

    const port = await startServer(app, 0);
    await app.close();

    expect(port).toBeGreaterThan(0);
    expect(logs()).toContain("server_started");
    expect(logs()).toContain("server_stopped");
    expect(logs()).not.toMatch(LEAK);
  });

  it("redacts messages and fields logged directly", async () => {
    const { logStream, logs } = capture();
    const app = buildApp({ logStream });

    app.log.info({ url: "/x?email=jane@example.org" }, "Server listening at http://127.0.0.1:1");
    await app.close();

    expect(logs()).toContain('"msg":"redacted"');
    expect(logs()).not.toContain('"url"');
    expect(logs()).not.toMatch(LEAK);
  });

  it("drops a route value that is not a plain route pattern", async () => {
    const { logStream, logs } = capture();
    const app = buildApp({ logStream });

    app.log.info({ route: "/x?email=jane@example.org", statusCode: 200 }, "request");
    await app.close();

    expect(logs()).toContain('"statusCode":200');
    expect(logs()).not.toContain('"route"');
    expect(logs()).not.toMatch(LEAK);
  });
});
