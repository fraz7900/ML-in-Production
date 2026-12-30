// T-051 H9a fix 1: what the caller of the command sees when something rare goes wrong (F-T-051-861 to 865, 876 to 881).
import { execFileSync, spawn } from "node:child_process";
import { closeSync, constants, openSync, writeSync } from "node:fs";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { skipDbTests } from "../test-db.js";
import { readFixtures } from "./test-read-fixtures.js";

const BACKEND = fileURLToPath(new URL("../..", import.meta.url));
const NONE = "urgent_unopened=0 oldest_hours=none about_reader=0 result=ok\n";
const HUNG_MS = 12_000;
const FAILED = { code: 2, out: "", err: "look_failed\n", hung: false };
const UNWRITTEN = { code: 2, out: "", err: "line_not_written\n", hung: false };

// tsx starts esbuild with the command's own stderr, and that makes a pipe shared by both streams blocking again, which the
// built command never meets. Node's type transform starts no process; only the endings of our own imports are changed.
const NO_CHILD = ["--experimental-transform-types", "--import", `data:text/javascript,${encodeURIComponent(
  'import { registerHooks } from "node:module"; registerHooks({ resolve: (name, context, next) => '
  + 'next(/^\\.\\.?\\/.*\\.js$/.test(name) && context.parentURL?.endsWith(".ts") ? name.replace(/js$/, "ts") : name, context) });')}`];

interface How { entry?: string; stdout?: number; stderr?: number; readerGone?: boolean; args?: string[]; preload?: string;
  loader?: string[]; fileLimit?: number }
function command(databaseUrl: string, { entry = "src/staff/waiting.ts", stdout, stderr, readerGone, args = [],
  preload, loader = ["--import", "tsx"], fileLimit }: How = {}) {
  return new Promise<{ code: number | null; out: string; err: string; hung: boolean }>((resolve) => {
    const [run, ...first] = fileLimit ? ["prlimit", `--fsize=${fileLimit}`, process.execPath] : [process.execPath];
    const child = spawn(run!, [...first, ...loader, ...preload ? ["--import", preload] : [], entry, ...args], {
      cwd: BACKEND, env: { PATH: process.env.PATH!, DEPLOY_ENV: "test", DATABASE_URL: databaseUrl },
      stdio: ["ignore", stdout ?? "pipe", stderr ?? "pipe"] });
    let out = ""; let err = ""; let hung = false;
    if (readerGone) child.stdout!.destroy();
    else child.stdout?.on("data", (data) => { out += data; });
    child.stderr?.on("data", (data) => { err += data; });
    const timer = setTimeout(() => { hung = true; child.kill("SIGKILL"); }, HUNG_MS);
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out, err, hung }); });
  });
}

// Between the command and the database: at `trigger` in what the client sends, cuts both sides or goes silent for good.
async function between(databaseUrl: string, trigger: (data: Buffer) => boolean, act: "cut" | "silent",
  reply: (data: Buffer) => Buffer = (data) => data) {
  const real = new URL(databaseUrl);
  const sockets: Socket[] = [];
  let reached = false;
  const server = createServer({ allowHalfOpen: true }, (client) => {
    const up = connect(Number(real.port), real.hostname);
    sockets.push(client, up);
    for (const socket of [client, up]) socket.on("error", () => undefined);
    client.on("data", (data) => {
      if (reached) return;
      reached = trigger(data);
      if (!reached) up.write(data);
      else if (act === "cut") { client.destroy(); up.destroy(); }
    });
    up.on("data", (data) => { if (!reached) client.write(reply(data)); });
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  const url = new URL(databaseUrl);
  url.hostname = "127.0.0.1";
  url.port = String((server.address() as AddressInfo).port);
  return { url: url.href, reached: () => reached, close: () => { sockets.forEach((s) => s.destroy()); server.close(); } };
}

// A pipe that is already full and that nobody reads.
async function fullPipe() {
  const dir = await mkdtemp(join(tmpdir(), "waiting-"));
  const path = join(dir, "pipe");
  execFileSync("mkfifo", [path]);
  // Both ends, so that opening for writing does not wait; non-blocking, so that filling it ends.
  const filler = openSync(path, constants.O_RDWR | constants.O_NONBLOCK);
  const writer = openSync(path, "w");
  const block = Buffer.alloc(4096, "x");
  for (const chunk of [block, Buffer.from("x")]) {
    try {
      for (;;) writeSync(filler, chunk);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EAGAIN") throw error;
    }
  }
  return { writer, async close() { closeSync(writer); closeSync(filler); await rm(dir, { recursive: true }); } };
}

describe.skipIf(skipDbTests)("T-051 H9a: what the caller sees when something goes wrong", () => {
  const t = readFixtures();

  it("F-T-051-861/877: a line that cannot be written is exit 2 and one word", async () => {
    const full = openSync("/dev/full", "w");
    try {
      for (const how of [{ stdout: full }, { readerGone: true }]) {
        expect.soft(await command(t.url, how)).toEqual(UNWRITTEN);
      }
      expect.soft((await command(t.url, { stderr: full, args: ["x"] })).code).toBe(2);
      expect.soft((await command(t.url, { stdout: full, stderr: full })).code).toBe(2);
    } finally {
      closeSync(full);
    }
  }, 60_000);

  it("F-T-051-877: a full pipe that nobody reads does not hold the process", async () => {
    const pipe = await fullPipe();
    try {
      expect(await command(t.url, { stdout: pipe.writer })).toEqual(UNWRITTEN);
      expect(await command(t.url, { stdout: pipe.writer, stderr: pipe.writer, loader: NO_CHILD }))
        .toEqual({ ...UNWRITTEN, err: "" });
    } finally {
      await pipe.close();
    }
  }, 30_000);

  it("F-T-051-899/893: a file that takes only part of the line is exit 2 and one word", async () => {
    const dir = await mkdtemp(join(tmpdir(), "waiting-"));
    // Room for 24 more bytes under a limit that is far above what the start itself writes.
    const [limit, room] = [4_000_000, 24];
    await writeFile(join(dir, "out"), Buffer.alloc(limit - room));
    const file = openSync(join(dir, "out"), "a");
    try {
      expect(await command(t.url, { stdout: file, fileLimit: limit })).toEqual(UNWRITTEN);
      expect((await stat(join(dir, "out"))).size).toBe(limit);
    } finally {
      closeSync(file);
      await rm(dir, { recursive: true });
    }
  }, 30_000);

  it("F-T-051-862: started without the ending, it looks all the same", async () => {
    const [a, b] = [await t.account(), await t.account()];
    await t.report(a, b, { category: "self_harm" });
    expect(await command(t.url, { entry: "src/staff/waiting" })).toEqual({ code: 1,
      out: "urgent_unopened=1 oldest_hours=1 about_reader=0 result=waiting\n", err: "", hung: false });
  }, 30_000);

  it("F-T-051-876/865: the driver's warning about an SSL mode stays off the streams", async () => {
    const url = new URL(t.url);
    url.searchParams.set("sslmode", "require");
    url.username = "missing_h9a_role";
    url.password = "MARKED_PASSWORD"; // pragma: allowlist secret
    expect(await command(url.href)).toEqual(FAILED);
  }, 30_000);

  it("F-T-051-878: a throw inside the driver's socket callback names no setting and is not exit 1", async () => {
    const url = new URL(t.url);
    url.searchParams.set("sslnegotiation", "direct");
    url.searchParams.set("ssl", "MARKED_SETTING");
    expect(await command(url.href)).toEqual(FAILED);
  }, 30_000);

  it("F-T-051-879/863: a goodbye that is never answered does not keep the process", async () => {
    // "X" is the protocol's closing message.
    const way = await between(t.url, (data) => data[0] === 0x58, "silent");
    try {
      const run = await command(way.url);
      expect(way.reached()).toBe(true);
      expect(run).toEqual({ code: 0, out: NONE, err: "", hung: false });
    } finally {
      way.close();
    }
  }, 30_000);

  it("ends within the hard limit when something hangs that no other limit covers", async () => {
    // The command's loading of its four modules never ends: no connection or statement limit has started then.
    const preload = `data:text/javascript,${encodeURIComponent("const all = Promise.all.bind(Promise); "
      + "Promise.all = (list) => list.length === 4 ? new Promise(() => setInterval(() => {}, 1000)) : all(list);")}`;
    const started = Date.now();
    expect(await command(t.url, { preload })).toEqual(FAILED);
    const took = Date.now() - started;
    expect(took).toBeGreaterThanOrEqual(8_000);
    expect(took).toBeLessThan(10_000);
  }, 30_000);

  it("F-T-051-864: a connection that ends after the answer does not change it", async () => {
    // The server's own words when it is shut down, in the same packet as its reply to the COMMIT.
    const fields = Buffer.from("SFATAL\0C57P01\0Mterminating connection\0\0");
    const fatal = Buffer.concat([Buffer.from([0x45, 0, 0, 0, fields.length + 4]), fields]);
    let added = false;
    const way = await between(t.url, () => false, "cut", (data) => {
      if (!data.includes("COMMIT\0")) return data;
      added = true;
      return Buffer.concat([data, fatal]);
    });
    try {
      expect(await command(way.url)).toEqual({ code: 0, out: NONE, err: "", hung: false });
      expect(added).toBe(true);
    } finally {
      way.close();
    }
  }, 30_000);

  it("F-T-051-864: a connection cut in the query is look_failed", async () => {
    const way = await between(t.url, (data) => data.includes("FROM reports"), "cut");
    try {
      expect(await command(way.url)).toEqual(FAILED);
      expect(way.reached()).toBe(true);
    } finally {
      way.close();
    }
  }, 30_000);
});
