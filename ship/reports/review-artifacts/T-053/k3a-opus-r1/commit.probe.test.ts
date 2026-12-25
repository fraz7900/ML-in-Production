// First the log, then the screen: is a text ever given out without its line? The command's connection goes through a proxy
// that sees every message to PostgreSQL and fails at a chosen one (the technique of the K2c review).
import { connect, createServer, type AddressInfo, type Server } from "node:net";

import type { Pool } from "pg";
import { afterAll, beforeAll, expect, it } from "vitest";

import { createAppPool } from "@src/app.js";
import { inForce, listReports } from "@src/staff/read.js";
import { declineReport, readReport } from "@src/staff/report.js";

import { delay, kit, type Kit } from "./kit.js";

type Fault = "drop before" | "drop after" | "answer never" | "answer late";
const WORDS = "secret words";
let k: Kit;
beforeAll(async () => { k = await kit(); });
afterAll(async () => { await k?.close(); });

async function through(fault: Fault, text: string): Promise<{ pool: Pool; end: () => Promise<void>; hit: () => boolean }> {
  const target = new URL(k.suite.config.DATABASE_URL);
  let hit = false;
  const server: Server = createServer((client) => {
    const upstream = connect(Number(target.port || 5432), target.hostname);
    let mute = false;
    const kept: Buffer[] = [];
    client.on("error", () => undefined);
    upstream.on("error", () => undefined);
    client.on("data", (data) => {
      if (!hit && data.includes(text)) {
        hit = true;
        if (fault === "drop before") { client.destroy(); upstream.destroy(); return; }
        mute = true;
        upstream.write(data);
        if (fault === "drop after") setTimeout(() => { client.destroy(); upstream.destroy(); }, 250);
        if (fault === "answer late") setTimeout(() => { mute = false; for (const one of kept) client.write(one); }, 1_000);
        return;
      }
      upstream.write(data);
    });
    upstream.on("data", (data) => { if (mute) kept.push(data); else client.write(data); });
    client.on("close", () => upstream.destroy());
    upstream.on("close", () => client.destroy());
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const url = new URL(target);
  url.hostname = "127.0.0.1";
  url.port = String((server.address() as AddressInfo).port);
  const pool = createAppPool(url.href, 1);
  return { pool, hit: () => hit, end: async () => { await pool.end().catch(() => undefined); server.close(); } };
}

const FAULTS: [Fault, string][] = [["drop before", "COMMIT"], ["drop after", "COMMIT"], ["answer never", "COMMIT"],
  ["answer late", "COMMIT"], ["drop before", "INSERT INTO staff_log"], ["drop after", "INSERT INTO staff_log"],
  ["answer never", "INSERT INTO staff_log"], ["drop after", "BEGIN"], ["answer never", "FROM accounts"]];
const ACTS = {
  open_report: (pool: Pool, id: string) => readReport(pool, { staff: "s1" }, id),
  list: (pool: Pool) => listReports(pool, { staff: "s1" }),
  in_force: (pool: Pool) => inForce(pool, { staff: "s1" }),
  refused: (pool: Pool, id: string) => declineReport(pool, { staff: "s1" }, id),
};

for (const [name, act] of Object.entries(ACTS)) {
  it.each(FAULTS)(`${name}: %s at %s`, async (fault, text) => {
    const [a, b] = [await k.people.person(), await k.people.person()];
    const id = await k.report(a, b, { text: WORDS });
    const before = (await k.lines()).length;
    const way = await through(fault, text);
    const began = Date.now();
    const answer = await act(way.pool, id);
    const took = Date.now() - began;
    await delay(400);
    const written = (await k.lines()).length - before;
    await way.end();
    process.stderr.write(`COMMIT ${name}: ${fault} at ${text}: ${answer.answer} | ${took} ms | lines ${written} | hit ${way.hit()}\n`);
    const gave = answer.answer === "shown" || answer.answer === "noted";
    if (gave) expect(written).toBe(1);
    else expect(answer).toEqual({ answer: expect.stringMatching(/^(busy|not_shown)$/) });
    expect(took).toBeLessThan(3_500);
  });
}
