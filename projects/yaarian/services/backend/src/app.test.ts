import { Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import { buildApp } from "./app.js";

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
    expect(text).toContain('"errName":"Error"');
    expect(text).toContain('"route":"/boom"');
  });
});
