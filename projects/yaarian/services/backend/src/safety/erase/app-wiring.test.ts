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

  // Loaded into the started process: it says which mode reached the erasing loop, and lets that loop turn every 100 ms
  // instead of once a minute (F-T-052-2044). Nothing else differs from the real program.
  const seen = `import { registerHooks } from "node:module";
    registerHooks({ load(url, context, next) {
      const loaded = next(url, context);
      if (!url.endsWith("/src/safety/erase/loop.ts")) return loaded;
      return { ...loaded, source: String(loaded.source) + "\\nimport { writeSync } from 'node:fs'; const made = createEraseLoop;"
        + "createEraseLoop = (o) => { writeSync(1, 'erase mode ' + o.mode + '\\\\n'); return made({ ...o, tickMs: 100 }); };" };
    } });`;

  // The executable itself, in a process of its own (the mock above does not reach it).
  async function withServer(mode: "off" | "all", use: (out: () => string) => Promise<void>) {
    const child = spawn(process.execPath,
      ["--import", "tsx", "--import", `data:text/javascript,${encodeURIComponent(seen)}`, "src/index.ts"], {
        cwd: fileURLToPath(new URL("../../..", import.meta.url)),
        stdio: ["ignore", "pipe", "pipe"],
        env: { PATH: process.env.PATH, DEPLOY_ENV: "development", DATABASE_URL: suite.config.DATABASE_URL,
          REDIS_URL: suite.config.REDIS_URL, PORT: "0", CONSENT_ERA: "7", ERASING: mode },
      });
    let out = "";
    child.stdout.on("data", (chunk) => { out += String(chunk); });
    child.stderr.on("data", (chunk) => { out += String(chunk); });
    const exited = new Promise<number | null>((resolve) => { child.once("exit", resolve); });
    try {
      await vi.waitFor(() => expect(out).toContain('{"commit":'), { timeout: 20_000, interval: 100 });
      await use(() => out);
      child.kill("SIGTERM");
      expect(await exited).toBe(0);
    } finally {
      child.kill("SIGKILL");
    }
  }

  const people = (tag: string) => suite.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
    VALUES ($1 || 'a', $1 || 'a', current_date, true), ($1 || 'b', $1 || 'b', current_date, true)`, [tag]);
  const count = async (from: string) => (await suite.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${from}`)).rows[0]!.n;

  it("the real server starts with ERASING=all on a database and stops on SIGTERM (S6b2)", async () => {
    await people("acct_all_");
    await suite.pool.query(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
      VALUES ('due', 'acct_all_a', 'acct_all_b', 'new_here', 'declined', now() - interval '900 hours', now() - interval '100 hours')`);
    await withServer("all", async (out) => {
      expect(out()).toContain("erase mode all\n");
      await vi.waitFor(async () => expect(await count("friend_requests")).toBe(0), { timeout: 20_000 }); // only `all` does that
    });
  }, 60_000);

  // F-T-052-2040: `off` stops the erasing loop only. The server's upkeep goes on.
  it("the real server with ERASING=off deletes a report whose time is over, and no due chat", async () => {
    await people("acct_off_");
    await suite.pool.query(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at)
      VALUES ('pair_off', 'acct_off_a', 'acct_off_b', now() - interval '400 hours', now(), now() - interval '100 hours')`);
    await suite.pool.query(`INSERT INTO messages (id, friendship_id, sender, text, sent_at)
      VALUES ('said_off', 'pair_off', 'acct_off_a', 'x', now())`);
    await suite.pool.query(`INSERT INTO reports (id, reporter, target, context, category, created_at, preserved, preserved_at,
        retain_until) SELECT id, 'acct_off_a', 'acct_off_b', 'profile', 'other', now() - interval '500 days', kept,
        CASE WHEN kept THEN now() - interval '400 days' END, now() - interval '10 days' -- kept, and its year is over too
      FROM (VALUES ('over', false), ('kept', true)) r (id, kept)`);
    await suite.pool.query("UPDATE erase_line SET line = clock_timestamp() - interval '60 hours'");
    await withServer("off", async () => {
      const turned = "erase_line WHERE line > clock_timestamp() - interval '49 hours'"; // the loop has had a turn
      await vi.waitFor(async () => expect([await count(turned), await count("reports WHERE id = 'over'")]).toEqual([1, 0]),
        { timeout: 20_000 });
      await new Promise((done) => setTimeout(done, 500)); // some turns more
      expect([await count("reports WHERE id = 'kept'"), await count("messages")]).toEqual([1, 1]);
    });
  }, 60_000);
});
