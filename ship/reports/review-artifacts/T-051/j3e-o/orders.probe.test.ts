// J3e round 2: every order of a stop, own pools, each server behind its own small proxy to the database, all at once in one worker.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { connect, createServer, type Socket } from "node:net";

import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "@src/app.js";
import { Revocations } from "@src/auth/revocations.js";
import { isolatedDatabase } from "@src/test-db.js";

const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const BACKEND = new URL("../../projects/yaarian/services/backend/", import.meta.url).pathname;
const HERE = new URL(".", import.meta.url).pathname;
const LIMIT = 75_000;
let handles = 0;
const body = () => ({ installId: randomUUID(), handle: `ord_${String.fromCharCode(97 + Math.floor(handles / 26), 97 + handles++ % 26)}`,
  clientVersion: "2.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
const unhandled: string[] = [];
const onUnhandled = (error: unknown) => { unhandled.push(String(error)); };

interface Proxy { port: number; listens: number; firstListen: Promise<void>; slow: number[]; hole: boolean; cut: () => void; end: () => void }
// slow: how long the answer to the first, second LISTEN is held back. hole: nothing passes any more, and nothing is closed.
async function proxyTo(target: URL): Promise<Proxy> {
  const pairs = new Set<Socket>();
  let heard!: () => void;
  const proxy = { listens: 0, slow: [], hole: false, firstListen: new Promise<void>((resolve) => { heard = resolve; }) } as unknown as Proxy;
  const server = createServer({ allowHalfOpen: true }, (near) => {
    const far = connect({ port: Number(target.port || 5432), host: target.hostname, allowHalfOpen: true });
    let heldUntil = 0;
    for (const one of [near, far]) { pairs.add(one); one.on("error", () => undefined).on("close", () => pairs.delete(one)); }
    near.on("data", (chunk) => {
      if (proxy.hole) return;
      if (chunk.includes("LISTEN ")) { heldUntil = Date.now() + (proxy.slow[proxy.listens] ?? 0); proxy.listens += 1; heard(); }
      far.write(chunk);
    });
    far.on("data", (chunk) => { setTimeout(() => { if (!proxy.hole) near.write(chunk); }, Math.max(0, heldUntil - Date.now())); });
    near.on("end", () => { if (!proxy.hole) far.end(); });
    far.on("end", () => { if (!proxy.hole) near.end(); });
    near.on("close", () => far.destroy());
    far.on("close", () => { if (!proxy.hole) near.destroy(); });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  proxy.port = (server.address() as { port: number }).port;
  proxy.cut = () => { server.close(); for (const one of pairs) one.destroy(); };
  proxy.end = proxy.cut;
  return proxy;
}

describe("J3e every order of a stop", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const seen = new Map<number, { rev: Revocations; inListen: boolean; acquired: number; released: number; takeDelay: number }>();
  const takeDelays = new Map<number, number>();
  const listen = Revocations.prototype.listen;
  beforeAll(async () => {
    process.on("unhandledRejection", onUnhandled);
    suite = await isolatedDatabase();
    Revocations.prototype.listen = async function (this: Revocations) {
      const { pool } = this as unknown as { pool: { options: { connectionString: string }; connect: (...a: unknown[]) => unknown; on: (e: string, f: () => void) => void } };
      const port = Number(new URL(pool.options.connectionString).port);
      if (!seen.has(port)) {
        const entry = { rev: this, inListen: false, acquired: 0, released: 0, takeDelay: takeDelays.get(port) ?? 0 };
        seen.set(port, entry);
        const take = pool.connect.bind(pool);
        pool.connect = (...args: unknown[]) => {
          if (args.length || !entry.inListen) return take(...args); // pool.query and transactions
          entry.acquired += 1;
          return (async () => {
            const client = await take() as { release: (e?: unknown) => void };
            const release = client.release.bind(client);
            client.release = (e) => { entry.released += 1; release(e); };
            if (entry.takeDelay) await pause(entry.takeDelay);
            return client;
          })();
        };
      }
      const entry = seen.get(port)!;
      entry.inListen = true; // the connection is asked for before the first await
      try { return listen.call(this); } finally { entry.inListen = false; }
    };
  });
  afterAll(async () => {
    Revocations.prototype.listen = listen;
    process.off("unhandledRejection", onUnhandled);
    console.log(`J3E unhandled in the whole run: ${unhandled.length} ${unhandled.slice(0, 3).join(" ")}`);
    await suite?.close();
  });

  const through = (proxy: Proxy) => {
    const url = new URL(suite.config.DATABASE_URL);
    url.port = String(proxy.port);
    return url.href;
  };
  const server = async (takeDelay = 0) => {
    const proxy = await proxyTo(new URL(suite.config.DATABASE_URL));
    takeDelays.set(proxy.port, takeDelay);
    const app = buildApp({ config: { ...suite.config, DATABASE_URL: through(proxy) }, redisPrefix: suite.redisPrefix });
    const port = await startServer(app, 0);
    const person = async () => {
      const made = await app.inject({ method: "POST", url: "/v1/accounts", payload: body() });
      expect(made.statusCode, made.body).toBe(201);
      return made.json<{ sessionToken: string }>().sessionToken;
    };
    // The raw first line and the close code are both of interest, so a socket tells how it opened and how it ended.
    const socket = (token: string) => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", token]);
      const opened = new Promise<boolean>((resolve) => { ws.onopen = () => resolve(true); ws.onerror = () => resolve(false); });
      const code = new Promise<number>((resolve) => { ws.onclose = (event) => resolve(event.code); });
      return { ws, opened, code };
    };
    const raw = (token: string) => new Promise<string>((resolve) => {
      let answer = "";
      const client = connect(port, "127.0.0.1", () => client.write(["GET /v1/events HTTP/1.1", "Host: x", "Connection: Upgrade", "Upgrade: websocket",
        "Sec-WebSocket-Version: 13", `Sec-WebSocket-Key: ${Buffer.alloc(16).toString("base64")}`, `Sec-WebSocket-Protocol: yaarian.v1, ${token}`, "", ""].join("\r\n")));
      client.on("data", (chunk) => { answer += chunk; }).on("error", () => undefined).on("close", () => resolve(answer.split("\r\n")[0] || "nothing"));
    });
    const stop = async (name: string, limit = LIMIT) => {
      const from = performance.now();
      const how = await Promise.race([app.close().then(() => "stopped", (error: Error) => `REJECTED ${error.message}`), pause(limit).then(() => "HANGS")]);
      const entry = seen.get(proxy.port);
      const lease = entry ? `taken ${entry.acquired}, given back ${entry.released}` : "never taken";
      console.log(`STOP ${name}: ${how} after ${Math.round(performance.now() - from)} ms; LISTEN ${proxy.listens}; ${lease}`);
      return { how, taken: entry?.acquired ?? 0, back: entry?.released ?? 0 };
    };
    return { app, proxy, port, person, socket, raw, stop };
  };
  const clean = { how: "stopped", taken: 1, back: 1 };

  it.concurrent("codes: 15 open sockets of three people, and a second and third close()", async () => {
    const s = await server();
    const people = [await s.person(), await s.person(), await s.person()];
    const all = Array.from({ length: 15 }, (_, index) => s.socket(people[index % 3]!));
    expect(await Promise.all(all.map(({ opened }) => opened))).toEqual(all.map(() => true));
    const others = [s.app.close(), s.app.close()];
    expect(await s.stop("15 sockets, close() three times")).toEqual(clean);
    await Promise.all(others);
    const codes = await Promise.all(all.map(({ code }) => code));
    console.log(`CODES open sockets ${[...new Set(codes)].join(",")}`);
    expect(s.proxy.listens).toBe(2);
  });
  it.concurrent("codes: what a waiting sign-in is told, LISTEN 1 s late", async () => {
    const s = await server();
    s.proxy.slow = [1_000, 0];
    const answer = s.raw(await s.person());
    await s.proxy.firstListen;
    expect(await s.stop("sign-in waits in the first LISTEN (1 s)")).toEqual(clean);
    console.log(`CODES waiting sign-in ${await answer}`);
  });
  it.concurrent("before the first socket, before ready, during ready", async () => {
    const s = await server();
    expect(await s.stop("no socket ever")).toEqual({ how: "stopped", taken: 0, back: 0 });
    const never = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix });
    const during = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix });
    const starting = during.ready().then(() => "ready", (error: Error) => error.message);
    for (const [name, app] of [["never made ready", never], ["during ready", during]] as const) {
      const how = await Promise.race([app.close().then(() => "stopped", (error: Error) => `REJECTED ${error.message}`), pause(10_000).then(() => "HANGS")]);
      console.log(`STOP ${name}: ${how}`);
      expect(how).toBe("stopped");
    }
    await starting;
  });
  it.concurrent("while the connection is being taken", async () => {
    const s = await server(1_500);
    const { opened } = s.socket(await s.person());
    while (!seen.get(s.proxy.port)?.acquired) await pause(10);
    expect(await s.stop("while the connection is being taken")).toEqual(clean);
    expect([await opened, s.proxy.listens]).toEqual([false, 0]);
  });
  it.concurrent("between the two LISTEN, twenty people waiting", async () => {
    const s = await server();
    s.proxy.slow = [0, 4_000];
    const token = await s.person();
    const all = Array.from({ length: 20 }, () => s.socket(token));
    while (s.proxy.listens < 2) await pause(5);
    expect(await s.stop("in the second LISTEN, 20 sign-ins")).toEqual(clean);
    expect(await Promise.all(all.map(({ opened }) => opened))).toEqual(all.map(() => false));
  });
  it.concurrent("a new sign-in after the stop began, while an old request is still open", async () => {
    const s = await server();
    const token = await s.person();
    s.proxy.slow = [3_000];
    const first = s.socket(token);
    await s.proxy.firstListen;
    const stopped = s.stop("a new sign-in after the stop began");
    await pause(200);
    const late = s.socket(token);
    expect([await late.opened, await first.opened, await stopped]).toEqual([false, false, clean]);
  });
  it.concurrent("the database gone: with an open socket, and in a LISTEN", async () => {
    const open = await server();
    const one = open.socket(await open.person());
    expect(await one.opened).toBe(true);
    open.proxy.cut();
    await pause(300);
    expect(await open.stop("database gone 0.3 s before, socket open")).toEqual(clean);
    console.log(`CODES database gone ${await one.code}`);

    const same = await server();
    expect(await same.socket(await same.person()).opened).toBe(true);
    same.proxy.cut(); // in the same moment
    expect(await same.stop("database gone at the same moment")).toEqual(clean);

    const during = await server();
    during.proxy.slow = [5_000];
    const { opened } = during.socket(await during.person());
    await during.proxy.firstListen;
    const stopped = during.stop("database gone in a LISTEN, after the stop began");
    await pause(300);
    during.proxy.cut();
    expect([await opened, await stopped]).toEqual([false, clean]);
  });
  it.concurrent("a LISTEN that never answers", async () => {
    const s = await server();
    s.proxy.slow = [70_000];
    const { opened } = s.socket(await s.person());
    await s.proxy.firstListen;
    expect(await s.stop("a LISTEN that never answers")).toEqual(clean);
    expect(await opened).toBe(false);
  });
  it.concurrent.each(["fails", "hangs"])("a step of the onClose before it that %s", async (how) => {
    const s = await server();
    expect(await s.socket(await s.person()).opened).toBe(true);
    let go: () => void = () => undefined;
    (s.app as unknown as { notice: { close: () => Promise<void> } }).notice.close = () =>
      how === "fails" ? Promise.reject(new Error("step")) : new Promise((resolve) => { go = resolve; });
    const ended = await s.stop(`a step before it ${how}`, 3_000);
    expect(ended).toEqual({ how: how === "fails" ? "REJECTED step" : "HANGS", taken: 1, back: 1 });
    go();
  });
  it.concurrent("given pool: what is still leased after a stop", async () => {
    const app = buildApp({ pool: suite.pool, config: suite.config, redisPrefix: suite.redisPrefix });
    const port = await startServer(app, 0);
    const token = (await app.inject({ method: "POST", url: "/v1/accounts", payload: body() })).json<{ sessionToken: string }>().sessionToken;
    await Promise.all([1, 2, 3].map(() => new Promise((resolve) => { new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", token]).onopen = resolve; })));
    await app.close();
    const leased = () => suite.pool.totalCount - suite.pool.idleCount;
    const at = leased();
    await pause(500);
    console.log(`STOP given pool: leased ${at} at once, ${leased()} after 500 ms`);
    expect(leased()).toBe(0);
  });

  const program = async (name: string, base: boolean, prepare: (o: { proxy: Proxy; port: number; token: string; open: () => Promise<boolean> }) => Promise<void>) => {
    const proxy = await proxyTo(new URL(suite.config.DATABASE_URL));
    const port = await new Promise<number>((resolve) => {
      const probe = createServer().listen(0, "127.0.0.1", () => { const at = (probe.address() as { port: number }).port; probe.close(() => resolve(at)); });
    });
    const child = spawn(process.execPath, ["--import", "tsx", ...(base ? ["--import", `${HERE}base-child.mjs`] : []), "src/index.ts"], { cwd: BACKEND,
      stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, DEPLOY_ENV: "development", DATABASE_URL: through(proxy), REDIS_URL: suite.config.REDIS_URL, PORT: String(port) } });
    let out = "";
    child.stdout.on("data", (chunk) => { out += chunk; });
    child.stderr.on("data", (chunk) => { out += chunk; });
    const exited = new Promise<string>((resolve) => child.on("exit", (code, signal) => resolve(`exit ${code ?? signal}`)));
    try {
      for (let tries = 0; !out.includes("commit"); tries++) {
        if (tries > 300) throw new Error(`not started: ${out}`);
        await pause(100);
      }
      const made = await fetch(`http://127.0.0.1:${port}/v1/accounts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body()) });
      const { sessionToken: token } = await made.json() as { sessionToken: string };
      const codes: number[] = [];
      await prepare({ proxy, port, token, open: () => new Promise((resolve) => {
        const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", token]);
        ws.onopen = () => resolve(true); ws.onerror = () => resolve(false); ws.onclose = (event) => { codes.push(event.code); };
      }) });
      const from = performance.now();
      child.kill("SIGTERM");
      const ended = await Promise.race([exited, pause(LIMIT).then(() => "STILL RUNNING")]);
      const ms = Math.round(performance.now() - from);
      console.log(`EXECUTABLE ${base ? "d4c1ef37" : "head    "} ${name}: ${ended} after ${ms} ms; codes ${codes.join(",")}; base files ${(out.match(/^BASE /gm) ?? []).length}`);
      return { ended, ms };
    } finally {
      if (child.exitCode === null) child.kill("SIGKILL"); // this child alone, which the test started itself
      proxy.end();
    }
  };
  for (const base of [false, true]) {
    const which = base ? "d4c1ef37" : "head";
    const judge = ({ ended, ms }: { ended: string; ms: number }) => { if (!base) expect([ended, ms < 60_000]).toEqual(["exit 0", true]); };
    it.concurrent(`program ${which}: ten open sockets`, async () => judge(await program("ten open sockets", base, async ({ open }) => {
      expect(await Promise.all(Array.from({ length: 10 }, open))).toEqual(Array(10).fill(true));
    })));
    it.concurrent(`program ${which}: two slow LISTEN`, async () => judge(await program("two LISTEN of 11.6 s", base, async ({ proxy, open }) => {
      proxy.slow = [11_600, 11_600];
      void open();
      await proxy.firstListen;
    })));
    it.concurrent(`program ${which}: database silent, socket open`, async () => judge(await program("database silent, socket open", base, async ({ proxy, open }) => {
      expect(await open()).toBe(true);
      await pause(300);
      proxy.hole = true;
    })));
    it.concurrent(`program ${which}: database silent in a LISTEN`, async () => judge(await program("database silent in a LISTEN", base, async ({ proxy, open }) => {
      proxy.slow = [70_000];
      void open();
      await proxy.firstListen;
      proxy.hole = true;
    })));
  }
});
