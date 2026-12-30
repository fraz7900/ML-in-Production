// Copy to services/backend/src/staff and run with the same DB settings as waiting.test.ts.
import { spawn } from "node:child_process";
import { connect, createServer, type Socket } from "node:net";
import { once } from "node:events";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { skipDbTests } from "../test-db.js";
import { readFixtures } from "./test-read-fixtures.js";

describe.skipIf(skipDbTests)("H9a single-line output", () => {
  const t = readFixtures();
  async function run(url: string, closePipe: boolean) {
    const child = spawn(process.execPath, ["--import", "tsx", "src/staff/waiting.ts"], {
      cwd: fileURLToPath(new URL("../..", import.meta.url)), timeout: 12000,
      env: { PATH: process.env.PATH, DEPLOY_ENV: "test", DATABASE_URL: url },
    });
    let out = "", err = "";
    child.stderr.on("data", chunk => { err += chunk; });
    if (closePipe) child.stdout.destroy();
    else child.stdout.on("data", chunk => { out += chunk; });
    const [code, signal] = await once(child, "close");
    return { code, signal, out, err };
  }
  it("F-T-051-876 emits one fixed word when an SSL connection fails", async () => {
    const url = new URL(t.url);
    url.searchParams.set("sslmode", "require");
    url.username = "missing_h9a_role";
    url.password = "MARKED_PASSWORD";
    expect(await run(url.href, false)).toEqual({code: 2, signal: null, out: "", err: "look_failed\n"});
  });
  it("F-T-051-877 cannot signal waiting on a closed pipe with zero reports", async () => {
    expect(await run(t.url, true)).toEqual({code: 2, signal: null, out: "", err: expect.stringMatching(/^[a-z_]+\n$/)});
  });
  it("F-T-051-878 never echoes a malformed SSL setting or exits 1 before querying", async () => {
    const url = new URL(t.url);
    url.searchParams.set("sslnegotiation", "direct");
    url.searchParams.set("ssl", "MARKED_SETTING");
    expect(await run(url.href, false)).toEqual({
      code: 2, signal: null, out: "", err: expect.stringMatching(/^(settings_invalid|look_failed)\n$/),
    });
  });
  it("F-T-051-879 terminates even if the peer never sends FIN after COMMIT", async () => {
    const url = new URL(t.url);
    const port = Number(url.port || 5432);
    const sockets: Socket[] = [];
    let clientEnded = false;
    const proxy = createServer({ allowHalfOpen: true }, client => {
      const db = connect(port, "127.0.0.1");
      sockets.push(client, db);
      client.on("error", () => db.destroy());
      db.on("error", () => client.destroy());
      client.on("end", () => { clientEnded = true; });
      client.pipe(db);
      db.pipe(client, { end: false });
    });
    try {
      proxy.listen(0, "127.0.0.1");
      await once(proxy, "listening");
      const addr = proxy.address();
      if (!addr || typeof addr === "string") throw new Error("proxy");
      url.port = String(addr.port);
      url.hostname = "127.0.0.1";
      const result = await run(url.href, false);
      expect(clientEnded).toBe(true);
      expect(result).toEqual({
        code: 0, signal: null, out: "urgent_unopened=0 oldest_hours=none about_reader=0 result=ok\n", err: "",
      });
    } finally {
      for (const socket of sockets) socket.destroy();
      proxy.close();
    }
  }, 20000);
});
