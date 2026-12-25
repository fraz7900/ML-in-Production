// The builder's own second process (src/staff/decide-command.ts, as the staff command will be), whose connection breaks at the
// COMMIT, before or after PostgreSQL has it. What does the person at the terminal see?
import { execFile } from "node:child_process";
import { connect, createServer, type AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { kit, type Kit } from "./kit.js";

const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;

describe("the command's process", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit(); });
  afterAll(async () => { await k?.close(); });

  it.each(["before", "after"])("ends with a fixed answer when the connection breaks %s the COMMIT is stored", async (when) => {
    const [gone] = await k.two();
    const target = new URL(k.suite.config.DATABASE_URL);
    const server = createServer((client) => {
      const upstream = connect(Number(target.port || 5432), target.hostname);
      let mute = false;
      const end = () => { client.destroy(); upstream.destroy(); };
      client.on("error", end).on("close", end);
      upstream.on("error", end).on("close", end).on("data", (data) => { if (!mute) client.write(data); });
      client.on("data", (data) => {
        if (!data.includes("COMMIT")) { upstream.write(data); return; }
        if (when === "before") { end(); return; }
        mute = true;
        upstream.write(data);
        setTimeout(end, 200);
      });
    });
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
    const url = new URL(target);
    url.port = String((server.address() as AddressInfo).port);
    const seen = await new Promise<{ code: unknown; out: string; err: string }>((resolve) => {
      execFile(process.execPath, ["--import", "tsx", "src/staff/decide-command.ts", gone.accountId],
        { cwd: BACKEND, timeout: 20_000, env: { ...process.env, DECIDE_DATABASE_URL: url.href } },
        (error, out, err) => { resolve({ code: error?.code ?? 0, out, err }); });
    });
    server.close();
    const [row] = await k.sql("SELECT status FROM accounts WHERE id = $1", [gone.accountId]);
    process.stderr.write(`PROCESS ${when}: stored ${row.status}; exit ${String(seen.code)}; out "${seen.out}"\n${seen.err}\n`);
    expect(row.status).toBe(when === "after" ? "suspended" : "active");
    expect(seen.err).toContain("staff_store_failed");
    expect(seen.err).not.toContain("Connection terminated unexpectedly");
  });
});
