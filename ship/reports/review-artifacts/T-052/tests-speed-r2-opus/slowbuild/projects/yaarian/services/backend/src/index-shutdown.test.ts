// T-051 (F-T-051-490/531/542): src/index.ts exits with the right status and bounds the time after close.
import { ChildProcess, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, rmdir, unlink, writeFile } from "node:fs/promises";
import { connect, createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { isolatedDatabase, skipDbTests } from "./test-db.js";

const BACKEND_DIR = fileURLToPath(new URL("..", import.meta.url));
// Shutdown may have to wait for a maintenance query of up to 12.5 s.
const SIGNAL_EXIT_LIMIT_MS = 40_000;
const POST_CLOSE_HEALTHY_LIMIT_MS = 1_500;
const SETUP_LIMIT_MS = 5_000;
const elapsedClock = () => performance.timeOrigin + performance.now();
let nextHandle = 0;
type ShutdownCase = "healthy" | "silent" | "failed";

// Instrument the real app's close promise in the child. A referenced timer makes the fallback necessary.
const preload = String.raw`
import { readFileSync } from "node:fs";
import { registerHooks, stripTypeScriptTypes } from "node:module";

const mode = process.env.YAARIAN_SHUTDOWN_TEST_CASE;
registerHooks({
  load(url, context, next) {
    if (!url.endsWith("/src/index.ts")) return next(url, context);
    const source = readFileSync(new URL(url), "utf8");
    const start = "await startServer(app, config.PORT);";
    if (source.split(start).length !== 2) throw new Error("shutdown test could not find the app");
    const instrumented = source.replace(start, () => [
      'if (' + JSON.stringify(mode) + ' === "failed") app.addHook("onClose", async () => { throw new Error("close failed"); });',
      'const closeApp = app.close.bind(app);',
      'app.close = () => closeApp().finally(() => {',
      '  markClose(2, "APP_CLOSED " + (performance.timeOrigin + performance.now()) + "\\n");',
      '  if (' + JSON.stringify(mode) + ' === "silent") setInterval(() => {}, 60_000);',
      '});',
      start,
    ].join("\n"));
    return {
      format: "module", shortCircuit: true,
      source: stripTypeScriptTypes('import { writeSync as markClose } from "node:fs";\n' + instrumented),
    };
  },
});
`;

async function startProxy(targetPort: number) {
  let hole = false;
  let heldBack = 0;
  const sockets = new Set<Socket>();
  const openAtSilence = new Set<Socket>();
  const server = createServer({ allowHalfOpen: true }, (near) => {
    const far = connect({ port: targetPort, host: "127.0.0.1", allowHalfOpen: true });
    for (const s of [near, far]) {
      sockets.add(s);
      s.on("error", () => undefined).on("close", () => sockets.delete(s));
    }
    const forward = (to: Socket, chunk: Buffer) => {
      if (!hole) to.write(chunk);
      else if (openAtSilence.has(near) && openAtSilence.has(far)) heldBack += 1;
    };
    near.on("data", (chunk) => forward(far, chunk));
    far.on("data", (chunk) => forward(near, chunk));
    near.on("end", () => { if (!hole) far.end(); });
    far.on("end", () => { if (!hole) near.end(); });
    near.on("close", () => far.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  if (typeof addr !== "object" || addr === null) throw new Error("proxy has no port");
  return {
    port: addr.port,
    silence: () => {
      for (const socket of sockets) {
        if (socket.readyState === "open") openAtSilence.add(socket);
      }
      hole = true;
    },
    heldBack: () => heldBack,
    end: () => { server.close(); for (const s of sockets) s.destroy(); },
  };
}

async function freePort(): Promise<number> {
  const probe = createServer();
  return new Promise((resolve) => {
    probe.listen(0, "127.0.0.1", () => {
      const addr = probe.address();
      const port = typeof addr === "object" && addr !== null ? addr.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

describe.skipIf(skipDbTests)("T-051 J3g index.ts shutdown exit (F-T-051-490)", { timeout: 90_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 30_000);
  afterAll(async () => { await suite?.close(); }, 15_000);

  async function runChild(mode: ShutdownCase, observeProxy?: (proxy: Awaited<ReturnType<typeof startProxy>>) => void) {
    const dbUrl = new URL(suite.config.DATABASE_URL);
    const port = await freePort();
    const folder = await mkdtemp(join(tmpdir(), "yaarian-j3h-"));
    const preloadPath = join(folder, "close.mjs");
    let proxy: Awaited<ReturnType<typeof startProxy>> | undefined;
    let child: ChildProcess | undefined;
    let childClosed: Promise<unknown> | undefined;
    let out = "";
    const errors: unknown[] = [];
    try {
      await writeFile(preloadPath, preload);
      if (mode === "silent") {
        proxy = await startProxy(Number(dbUrl.port || 5432));
        observeProxy?.(proxy);
        dbUrl.port = String(proxy.port);
      }
      child = spawn(process.execPath, ["--import", "tsx", "--import", preloadPath, "src/index.ts"], {
        cwd: BACKEND_DIR,
        stdio: ["ignore", "pipe", "pipe"],
        env: {
          ...process.env,
          DEPLOY_ENV: "development",
          DATABASE_URL: dbUrl.href,
          REDIS_URL: suite.config.REDIS_URL,
          PORT: String(port),
          YAARIAN_SHUTDOWN_TEST_CASE: mode,
        },
      });
      child.stdout?.on("data", (chunk) => { out += String(chunk); });
      child.stderr?.on("data", (chunk) => { out += String(chunk); });
      childClosed = new Promise((resolve) => { child!.once("close", resolve); });
      const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null; at: number }>((resolve, reject) => {
        child!.once("error", reject);
        child!.once("exit", (code, signal) => resolve({ code, signal, at: elapsedClock() }));
      });
      const startDeadline = performance.now() + 20_000;
      while (!out.includes('{"commit":')) {
        if (performance.now() >= startDeadline || await Promise.race([exited, pause(100, null)])) {
          throw new Error(`child did not start: ${out}`);
        }
      }
      if (proxy) {
        const { sessionToken } = await setup("registration", (signal) => fetch(`http://127.0.0.1:${port}/v1/accounts`, {
          signal,
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            installId: randomUUID(),
            handle: `jhshutdown${++nextHandle}`,
            clientVersion: "2.0.0",
            acceptedTermsVersion: "2026-12-16",
            declaredAdult: true,
          }),
        }).then(async (made) => {
          expect(made.status).toBe(201);
          return (await made.json()) as { sessionToken: string };
        }));
        await setup("WebSocket", (signal) => new Promise<void>((resolve, reject) => {
          const ws = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", sessionToken]);
          ws.onopen = () => resolve();
          ws.onerror = () => reject(new Error(`ws failed to open: ${out}`));
          signal.addEventListener("abort", () => { if (ws.readyState === WebSocket.CONNECTING) ws.close(); }, { once: true });
        }));
        await pause(300);
        proxy.silence();
      }
      child.kill("SIGTERM");
      const result = await Promise.race([
        exited,
        pause(SIGNAL_EXIT_LIMIT_MS, "timeout" as const, { ref: false }),
      ]);
      if (result === "timeout") throw new Error(`child did not exit within ${SIGNAL_EXIT_LIMIT_MS} ms: ${out}`);
      await childClosed;
      const closedAt = /^APP_CLOSED (\d+(?:\.\d+)?)$/m.exec(out)?.[1];
      if (closedAt === undefined) throw new Error(`child did not report completion of close: ${out}`);
      return { ...result, postCloseMs: result.at - Number(closedAt), heldBack: proxy?.heldBack() ?? 0, out };
    } catch (error) {
      errors.push(error);
      throw error;
    } finally {
      await cleanUp();
    }

    async function setup<T>(step: string, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
      const controller = new AbortController();
      try {
        return await Promise.race([work(controller.signal), pause(SETUP_LIMIT_MS, undefined,
          { signal: controller.signal, ref: false }).then(() => { throw new Error(`${step} timed out: ${out}`); })]);
      } finally {
        controller.abort();
      }
    }

    async function cleanUp() {
      const errorsBeforeCleanup = errors.length;
      let canWaitForChild = true;
      try {
        if (child && child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      } catch (error) {
        errors.push(error);
        canWaitForChild = false;
      }
      try {
        proxy?.end();
      } catch (error) {
        errors.push(error);
      }
      if (canWaitForChild) await childClosed;
      await unlink(preloadPath).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") errors.push(error);
      });
      await rmdir(folder).catch((error: unknown) => { errors.push(error); });
      if (errors.length === errorsBeforeCleanup) return;
      if (errors.length > 1) throw new AggregateError(errors, "shutdown test and/or cleanup failed", { cause: errors[0] });
      throw errors[0];
    }
  }

  it("exits 0 promptly after a healthy SIGTERM close", async () => {
    const res = await runChild("healthy");
    expect(res.code).toBe(0);
    expect(res.signal).toBeNull();
    expect(res.postCloseMs).toBeLessThan(POST_CLOSE_HEALTHY_LIMIT_MS);
  });

  it("exits 0 about 2 s after close when the DB falls silent and a handle stays open", async () => {
    const res = await runChild("silent");
    expect(res.heldBack).toBeGreaterThan(0);
    expect(res.code).toBe(0);
    expect(res.signal).toBeNull();
    expect(res.postCloseMs).toBeGreaterThanOrEqual(1_500);
    expect(res.postCloseMs).toBeLessThan(4_000);
  });

  it("531: exits 1 and reports runtime_failed when close fails", async () => {
    const res = await runChild("failed");
    expect(res.code).toBe(1);
    expect(res.signal).toBeNull();
    expect(res.out.split("\n")).toContain('{"error":"runtime_failed"}');
  });

  it.each(["registration", "WebSocket"])("571: bounds a stalled %s and includes the child output", async (step) => {
    let release!: () => void;
    const stalled = new Promise<void>((resolve) => { release = resolve; });
    // F-T-051-611: the limit on the stalled step counts from its start; the child has its own 20 s before that.
    let begin!: () => void;
    const begun = new Promise<void>((resolve) => { begin = resolve; });
    // F-T-051-612: whether the step that ran out of time was also told to stop.
    let cancelled = () => false;
    if (step === "registration") vi.stubGlobal("fetch", async (_url: string, init: { signal: AbortSignal }) => {
      cancelled = () => init.signal.aborted;
      begin();
      await stalled;
      throw new Error("released by test");
    });
    else vi.stubGlobal("WebSocket", class {
      static CONNECTING = 0;
      readyState = 0;
      onerror?: () => void;
      close() { cancelled = () => true; }
      constructor() { release = () => this.onerror?.(); begin(); }
    });
    const run = runChild("silent").catch((error: unknown) => error);
    try {
      await Promise.race([begun, run]);
      const error = await Promise.race([run, pause(12_000, null, { ref: false })]);
      expect(error).toBeInstanceOf(Error);
      expect(String(error)).toContain(`${step} timed out`);
      expect(String(error)).toContain('{"commit":');
      expect(cancelled()).toBe(true);
    } finally {
      release();
      vi.unstubAllGlobals();
      await run;
    }
  }, 45_000); // 20 s to start, 5 s for the step before, 12 s for the stalled one, the rest for the clean-up.

  it("582: attempts proxy cleanup after a kill error and reports both errors in order", async () => {
    const stop = ChildProcess.prototype.kill;
    const setupError = new Error("registration failed");
    const killError = new Error("kill failed");
    const proxyError = new Error("proxy close failed");
    let closeProxy: (() => void) | undefined;
    vi.stubGlobal("fetch", () => Promise.reject(setupError));
    vi.spyOn(ChildProcess.prototype, "kill").mockImplementationOnce(function (this: ChildProcess) {
      stop.call(this, "SIGKILL");
      throw killError;
    });
    try {
      const error = await runChild("silent", (proxy) => {
        closeProxy = proxy.end;
        vi.spyOn(proxy, "end").mockImplementationOnce(() => { closeProxy!(); closeProxy = undefined; throw proxyError; });
      }).catch((error: unknown) => error);
      expect(error).toMatchObject({ errors: [setupError, killError, proxyError] });
    } finally {
      closeProxy?.();
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });

  it("612: does not wait for a child that a failed kill left alive", async () => {
    const stop = ChildProcess.prototype.kill;
    const setupError = new Error("registration failed");
    const killError = new Error("kill failed");
    let begin!: () => void;
    const begun = new Promise<void>((resolve) => { begin = resolve; });
    vi.stubGlobal("fetch", () => Promise.reject(setupError));
    const kill = vi.spyOn(ChildProcess.prototype, "kill").mockImplementationOnce(() => { begin(); throw killError; });
    const run = runChild("silent").catch((error: unknown) => error);
    try {
      await Promise.race([begun, run]);
      const error = await Promise.race([run, pause(5_000, null, { ref: false })]);
      expect(error).toMatchObject({ errors: [setupError, killError] });
      const living = kill.mock.contexts[0] as ChildProcess;
      expect([living.exitCode, living.signalCode]).toEqual([null, null]);
    } finally {
      const living = kill.mock.contexts[0] as ChildProcess | undefined;
      if (living && living.exitCode === null && living.signalCode === null) {
        const ended = new Promise((resolve) => living.once("close", resolve));
        stop.call(living, "SIGKILL");
        await ended;
      }
      await run;
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  }, 40_000);
});
