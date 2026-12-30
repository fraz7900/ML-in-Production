// T-051 H9a, review round 1 (Opus): reproductions. Belongs in services/backend/src/staff/ to run.
import { spawn } from "node:child_process";
import { closeSync, openSync } from "node:fs";
import net from "node:net";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { readFixtures } from "./test-read-fixtures.js";

const BACKEND = fileURLToPath(new URL("../..", import.meta.url));
const NONE = "urgent_unopened=0 oldest_hours=none about_reader=0 result=ok\n";
const HUNG_MS = 9_000;

interface How { entry?: string; stdout?: number; stderr?: number; readerGone?: boolean }
function command(databaseUrl: string, { entry = "src/staff/waiting.ts", stdout, stderr, readerGone }: How = {}, args: string[] = []) {
  return new Promise<{ code: number | null; out: string; err: string; hung: boolean }>((resolve) => {
    const child = spawn(process.execPath, ["--import", "tsx", entry, ...args], { cwd: BACKEND,
      env: { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: databaseUrl },
      stdio: ["ignore", stdout ?? "pipe", stderr ?? "pipe"] });
    let out = ""; let err = ""; let hung = false;
    if (readerGone) child.stdout!.destroy();
    else child.stdout?.on("data", (data) => { out += data; });
    child.stderr?.on("data", (data) => { err += data; });
    const timer = setTimeout(() => { hung = true; child.kill("SIGKILL"); }, HUNG_MS);
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out, err, hung }); });
  });
}

// Between the command and the database: at `trigger` in what the client sends, cuts both sides or goes silent.
async function between(databaseUrl: string, trigger: (data: Buffer) => boolean, act: "cut" | "silent") {
  const real = new URL(databaseUrl);
  const sockets: net.Socket[] = [];
  let reached = false;
  const server = net.createServer({ allowHalfOpen: true }, (client) => {
    const up = net.connect(Number(real.port), real.hostname);
    sockets.push(client, up);
    for (const socket of [client, up]) socket.on("error", () => undefined);
    client.on("data", (data) => {
      if (reached) return;
      reached = trigger(data);
      if (!reached) up.write(data);
      else if (act === "cut") { client.destroy(); up.destroy(); }
    });
    up.on("data", (data) => { if (!reached) client.write(data); });
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const url = new URL(databaseUrl);
  url.port = String((server.address() as net.AddressInfo).port);
  return { url: url.href, reached: () => reached, close: () => { sockets.forEach((s) => s.destroy()); server.close(); } };
}

describe.skipIf(skipDbTests)("T-051 H9a review: what the caller sees", () => {
  const t = readFixtures();

  // F-T-051-861. No report waits, so exit 1 ("some wait") is untrue, and a stack is not one fixed word.
  it("does not say that a report waits, and prints no stack, when its line cannot be written", async () => {
    const full = openSync("/dev/full", "w");
    try {
      for (const how of [{ stdout: full }, { readerGone: true }]) {
        const run = await command(t.url, how);
        expect.soft(run.code).toBe(2);
        expect.soft(run.err).toMatch(/^[a-z_]*\n?$/);
      }
      // The same for the one word on stderr.
      expect.soft((await command(t.url, { stderr: full }, ["x"])).code).toBe(2);
    } finally {
      closeSync(full);
    }
  }, 40_000);

  // F-T-051-862. Node finds the file without its ending; the command then does nothing and ends with 0, also when one waits.
  it("never ends with 0 without having looked", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b, { category: "self_harm" });
    expect((await command(t.url, { entry: "src/staff/waiting" })).code).not.toBe(0);
  }, 20_000);

  // F-T-051-863. The answer is there and the command does not end.
  it("ends when the database goes silent at the goodbye", async () => {
    const way = await between(t.url, (data) => data[0] === 0x58, "silent");
    try {
      const run = await command(way.url);
      expect(way.reached()).toBe(true);
      expect(run.out).toBe(NONE);
      expect(run.hung).toBe(false);
    } finally {
      way.close();
    }
  }, 20_000);

  // F-T-051-864. Green at the head; red without the two listeners, which no test of the slice notices.
  it("says look_failed when the connection is cut in the query", async () => {
    const way = await between(t.url, (data) => data.includes("FROM reports"), "cut");
    try {
      expect(await command(way.url)).toEqual({ code: 2, out: "", err: "look_failed\n", hung: false });
      expect(way.reached()).toBe(true);
    } finally {
      way.close();
    }
  }, 20_000);
});
