// The builder's second process (src/staff/test-decide-command.ts, as the staff command will be), whose connection breaks at a
// chosen message, or whose database is not there at all. Never a raw error, never an exit by an uncaught exception.
import { execFile } from "node:child_process";
import { connect, createServer, type AddressInfo } from "node:net";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { kit, type Kit } from "./kit.js";

const BACKEND = new URL("../../projects/yaarian/services/backend", import.meta.url).pathname;

describe("the command's process", () => {
  let k: Kit;
  beforeAll(async () => { k = await kit(); });
  afterAll(async () => { await k?.close(); });
  const run = (accountId: string, database: string) => new Promise<{ code: unknown; out: string; err: string }>((resolve) => {
    execFile(process.execPath, ["--import", "tsx", "src/staff/test-decide-command.ts", accountId],
      { cwd: BACKEND, timeout: 20_000, env: { ...process.env, DECIDE_DATABASE_URL: database } },
      (error, out, err) => { resolve({ code: error?.code ?? 0, out, err }); });
  });

  it.each([["before", "COMMIT"], ["after", "COMMIT"], ["before", "UPDATE accounts"], ["after", "INSERT INTO staff_log"], ["before", "BEGIN"],
    ["after", "Terminate"]])("ends with a fixed answer when the connection breaks %s %s", async (when, text) => {
    const [gone] = await k.two();
    const target = new URL(k.suite.config.DATABASE_URL);
    const server = createServer((client) => {
      const upstream = connect(Number(target.port || 5432), target.hostname);
      let mute = false;
      const end = () => { client.destroy(); upstream.destroy(); };
      client.on("error", end).on("close", end);
      upstream.on("error", end).on("close", end).on("data", (data) => { if (!mute) client.write(data); });
      client.on("data", (data) => {
        // "Terminate" is the X message with which a pool says goodbye.
        const hit = text === "Terminate" ? data[0] === 0x58 && data.length === 5 : data.includes(text);
        if (!hit) { upstream.write(data); return; }
        if (when === "before") { end(); return; }
        mute = true;
        upstream.write(data);
        setTimeout(() => { client.resetAndDestroy(); upstream.destroy(); }, 200);
      });
    });
    await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
    const url = new URL(target);
    url.hostname = "127.0.0.1";
    url.port = String((server.address() as AddressInfo).port);
    const seen = await run(gone.accountId, url.href);
    server.close();
    const [row] = await k.sql("SELECT status FROM accounts WHERE id = $1", [gone.accountId]);
    process.stderr.write(`PROCESS ${when} ${text}: stored ${row.status}; exit ${String(seen.code)}; out ${seen.out.trim()}; err "${seen.err.slice(0, 300)}"\n`);
    expect([seen.code, seen.err]).toEqual([0, ""]);
    const { answer } = JSON.parse(seen.out) as { answer: string };
    if (answer === "not_stored" || answer === "busy") expect(row.status).toBe("active");
    if (answer === "done") expect(row.status).toBe("suspended");
  });

  it("ends with a fixed answer when there is no database, or no such one", async () => {
    const [gone] = await k.two();
    const refused = new URL(k.suite.config.DATABASE_URL);
    refused.port = "9";
    const unknown = new URL(k.suite.config.DATABASE_URL);
    unknown.pathname = "/yaarian_k2c_opus_missing";
    for (const [name, url] of [["refused", refused], ["unknown", unknown]] as const) {
      const seen = await run(gone.accountId, url.href);
      process.stderr.write(`PROCESS ${name}: exit ${String(seen.code)}; out ${seen.out.trim()}; err "${seen.err.slice(0, 300)}"\n`);
      expect([seen.code, seen.err]).toEqual([0, ""]);
    }
  });
});
