import { Writable } from "node:stream";

import { describe, expect, it } from "vitest";

import { buildApp } from "./app.js";

describe("buildApp logging", () => {
  it("serves /healthz without logging IP, query, or hostname", async () => {
    const chunks: string[] = [];
    const logStream = new Writable({
      write(chunk, _encoding, callback) {
        chunks.push(chunk.toString());
        callback();
      },
    });
    const app = buildApp({ logStream });

    const response = await app.inject({
      method: "GET",
      url: "/healthz?name=Jane",
      remoteAddress: "192.0.2.15",
    });
    await app.close();

    expect(response.json()).toEqual({ ok: true });
    const logs = chunks.join("");
    expect(logs.length).toBeGreaterThan(0);
    for (const forbidden of ["192.0.2.15", "Jane", "remoteAddress", "hostname", "?name="]) {
      expect(logs).not.toContain(forbidden);
    }
    expect(logs).toContain('"route":"/healthz"');
  });
});
