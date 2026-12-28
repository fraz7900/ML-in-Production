// T-052 F6b item 3: behavioral test verifying app.ts creates, starts, and awaits closing createEraseLoop.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const created: Array<{ mode: string; consentEra: number; start: ReturnType<typeof vi.fn>; close: ReturnType<typeof vi.fn> }> = [];
let releaseClose: (() => void) | undefined;

vi.mock("./loop.js", () => ({
  createEraseLoop: vi.fn((opts: { mode: string; consentEra: number }) => {
    const start = vi.fn();
    const close = vi.fn(() => new Promise<void>((resolve) => {
      if (releaseClose) {
        const prev = releaseClose;
        releaseClose = () => { prev(); resolve(); };
      } else {
        resolve();
      }
    }));
    created.push({ mode: opts.mode, consentEra: opts.consentEra, start, close });
    return { start, close, tick: vi.fn() };
  }),
}));

import { buildApp } from "../../app.js";
import { readConfig } from "../../config.js";
import { idleMedia } from "../../pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "../../test-db.js";

describe.skipIf(skipDbTests)("app.ts wires createEraseLoop (behavioral, 589/606)", () => {
  // Its own schema: an app with maintenance on raises the stored consent era, for good, in the database it is given.
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const settings = (more: Record<string, string>) =>
    readConfig({ DEPLOY_ENV: "test", DATABASE_URL: suite.config.DATABASE_URL, ...more });
  beforeAll(async () => { suite = await isolatedDatabase(); });
  afterAll(async () => { await suite?.close(); });
  afterEach(() => {
    created.length = 0;
    releaseClose = undefined;
    vi.clearAllMocks();
  });

  it("creates with config.ERASING ('off' and 'chats'), starts only on ready, awaits close on shutdown, and skips when maintenance is off", async () => {
    // maintenance off -> not created.
    const appNoMaint = buildApp({ config: settings({ ERASING: "chats" }), maintenance: false, media: idleMedia });
    await appNoMaint.ready();
    expect(created).toHaveLength(0);
    await appNoMaint.close();

    // Test every mode with maintenance on, each read from the setting itself.
    for (const mode of ["off", "chats", "all"] as const) {
      created.length = 0;
      let resolvedClose = false;
      releaseClose = () => { resolvedClose = true; };
      const app = buildApp({
        config: settings({ CONSENT_ERA: "7", ERASING: mode }),
        maintenance: true,
        media: idleMedia,
      });
      expect(created).toHaveLength(1);
      expect(created[0]!.mode).toBe(mode);
      expect(created[0]!.consentEra).toBe(7);
      expect(created[0]!.start).not.toHaveBeenCalled();

      await app.ready();
      expect(created[0]!.start).toHaveBeenCalledTimes(1);
      expect((await suite.pool.query("SELECT era::int AS era FROM consent_era")).rows).toEqual([{ era: 7 }]);

      let closeFinished = false;
      const closing = app.close().then(() => { closeFinished = true; });
      // Give microtasks a chance: close() MUST wait for eraseLoop.close()!
      await new Promise((r) => setTimeout(r, 20));
      expect(created[0]!.close).toHaveBeenCalledTimes(1);
      expect(closeFinished).toBe(false);
      releaseClose();
      await closing;
      expect(resolvedClose).toBe(true);
      expect(closeFinished).toBe(true);
    }
  });

  // The executable itself, in a process of its own (the mock above does not reach it).
  it("the real server starts with ERASING=all on a database and stops on SIGTERM (S6b2)", async () => {
    const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
      cwd: fileURLToPath(new URL("../../..", import.meta.url)),
      stdio: ["ignore", "pipe", "pipe"],
      env: { PATH: process.env.PATH, DEPLOY_ENV: "development", DATABASE_URL: suite.config.DATABASE_URL,
        REDIS_URL: suite.config.REDIS_URL, PORT: "0", CONSENT_ERA: "7", ERASING: "all" },
    });
    let out = "";
    child.stdout.on("data", (chunk) => { out += String(chunk); });
    child.stderr.on("data", (chunk) => { out += String(chunk); });
    const exited = new Promise<number | null>((resolve) => { child.once("exit", resolve); });
    try {
      await vi.waitFor(() => expect(out).toContain('{"commit":'), { timeout: 20_000, interval: 100 });
      child.kill("SIGTERM");
      expect(await exited).toBe(0);
    } finally {
      child.kill("SIGKILL");
    }
  }, 60_000);
});
