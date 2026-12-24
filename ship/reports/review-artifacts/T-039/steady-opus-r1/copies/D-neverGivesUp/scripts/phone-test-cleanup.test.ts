import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { chmodSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { withBackend } from "./e2e-backend.js";
import {
  CleanupStack,
  DB_NAME_RE,
  DEFAULT_CLEANUP_TIMEOUT_MS,
  dropIsolatedDatabase,
  isSameProcess,
  readProcessStartTime,
  readRunNote,
  sanitizeText,
  writeRunNote,
} from "./phone-test-cleanup.js";

const yaarianDir = fileURLToPath(new URL("../", import.meta.url));
const dataRoot = join(yaarianDir, "data");
const GOOD_DB = "yaarian_e2e_0123456789abcdef01234567";

let scratchRoot: string | undefined;

function makeFakeChild(pid: number, onKill?: (sig?: NodeJS.Signals) => void) {
  const emitter = new EventEmitter() as EventEmitter & {
    pid: number;
    exitCode: number | null;
    signalCode: NodeJS.Signals | null;
    killedWith: Array<NodeJS.Signals | undefined>;
    kill: (sig?: NodeJS.Signals) => boolean;
  };
  emitter.pid = pid;
  emitter.exitCode = null;
  emitter.signalCode = null;
  emitter.killedWith = [];
  emitter.kill = (sig?: NodeJS.Signals) => {
    emitter.killedWith.push(sig);
    onKill?.(sig);
    emitter.signalCode = sig ?? "SIGTERM";
    emitter.exitCode = 0;
    queueMicrotask(() => emitter.emit("exit", 0, emitter.signalCode));
    return true;
  };
  return emitter;
}

function makeFakeFetch() {
  return (async () => new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "content-type": "application/json" },
  })) as typeof fetch;
}

beforeEach(() => {
  mkdirSync(dataRoot, { recursive: true });
  scratchRoot = mkdtempSync(join(dataRoot, "s4-3a-test-"));
});

afterEach(() => {
  if (scratchRoot !== undefined) {
    rmSync(scratchRoot, { recursive: true, force: true });
    scratchRoot = undefined;
  }
});

describe("phone-test-cleanup (T-039 S4.3a)", () => {
  it("CleanupStack runs backwards, shares the same promise while pending, handles late pushes, and rejects pushes after done", async () => {
    const stack = new CleanupStack();
    const order: string[] = [];
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => { releaseFirst = resolve; });

    stack.push("first", async () => { order.push("first"); }, "cmd1");
    stack.push("second", async () => { order.push("second"); throw new Error("boom"); }, "cmd2");
    stack.push("third", async () => {
      order.push("third");
      await firstGate;
      stack.push("late", async () => { order.push("late"); }, "cmdLate");
    }, "cmd3");

    const p1 = stack.runAll();
    const p2 = stack.runAll();
    assert.strictEqual(p1, p2);
    await new Promise((r) => setTimeout(r, 10));
    releaseFirst();

    const [a, b] = await Promise.all([p1, p2]);
    assert.deepEqual(order, ["third", "late", "second", "first"]);
    assert.deepEqual(a, [{ label: "second", command: "cmd2" }]);
    assert.deepEqual(b, a);
    assert.throws(() => stack.push("after", async () => {}, "cmdAfter"), /already finished/);
  });

  it("CleanupStack times out a hanging step without unref() and runs later steps (separate process)", () => {
    assert.equal(DEFAULT_CLEANUP_TIMEOUT_MS, 15_000);
    const cleanupUrl = new URL("./phone-test-cleanup.ts", import.meta.url).href;
    const script = [
      `import assert from "node:assert/strict";`,
      `import { CleanupStack } from ${JSON.stringify(cleanupUrl)};`,
      `const order = [];`,
      `const stack = new CleanupStack();`,
      `stack.push("lower", async () => { order.push("lower"); }, "cmdLower");`,
      `stack.push("hang", () => new Promise(() => {}), "cmdHang", 50);`,
      `const leftovers = await stack.runAll();`,
      `assert.deepEqual(order, ["lower"]);`,
      `assert.deepEqual(leftovers, [{ label: "hang", command: "cmdHang" }]);`,
      `console.log("TIMEOUT_OK");`,
    ].join("\n");
    const res = spawnSync(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
      encoding: "utf8",
      cwd: yaarianDir,
      timeout: 10_000,
    });
    assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
    assert.match(res.stdout, /TIMEOUT_OK/);
  });

  it("writeRunNote replaces a pre-existing 0644 file atomically with mode 0600 and readRunNote distinguishes missing, unreadable, and invalid fields", () => {
    const dir = scratchRoot!;
    const notePath = join(dir, "phone-call-test.json");
    assert.deepEqual(readRunNote(notePath), { status: "missing" });
    assert.deepEqual(readRunNote(dir), { status: "unreadable", reason: "read" });

    writeFileSync(notePath, "not-valid-json-CONTENT", { mode: 0o644 });
    chmodSync(notePath, 0o644);
    const corrupt = readRunNote(notePath);
    assert.equal(corrupt.status, "unreadable");
    assert.equal(corrupt.reason, "json");
    assert.ok(!corrupt.reason.includes("CONTENT"));

    const note = {
      version: 1 as const,
      startedAt: "2026-12-23T00:00:00.000Z",
      database: GOOD_DB,
      backend: { pid: 4001, startTime: "100", port: 43210 },
      reversePorts: [17880, 17881],
    };
    writeRunNote(notePath, note);
    assert.equal(statSync(notePath).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(dir), ["phone-call-test.json"]);
    assert.deepEqual(readRunNote(notePath), { status: "ok", note });

    const invalidCases: Array<[string, Record<string, unknown>]> = [
      ["version", { ...note, version: 2 }],
      ["startedAt", { ...note, startedAt: "" }],
      ["stopped", { ...note, stopped: "yes" }],
      ["livekitStarted", { ...note, livekitStarted: "true" }],
      ["database", { ...note, database: [GOOD_DB] }],
      ["backend", { ...note, backend: { pid: 0, startTime: "100", port: 1 } }],
      ["backend", { ...note, backend: { pid: 4001, startTime: "", port: 1 } }],
      ["metro", { ...note, metro: true }],
      ["reversePorts", { ...note, reversePorts: "17880" }],
    ];
    for (const [expectedField, bad] of invalidCases) {
      writeFileSync(notePath, JSON.stringify(bad));
      const parsed = readRunNote(notePath);
      assert.equal(parsed.status, "unreadable", expectedField);
      assert.equal(parsed.reason, expectedField);
    }

    // F-T-039-802: writeRunNote rejects invalid notes before writing anything.
    const untouchedNotePath = join(dir, "untouched.json");
    assert.throws(() => writeRunNote(untouchedNotePath, {
      ...note,
      backend: { pid: 4001, startTime: "", port: 1 },
    }), /invalid run note \(backend\)/);
    assert.deepEqual(readRunNote(untouchedNotePath), { status: "missing" });

    // F-T-039-803 (1): atomic rename replaces a symlink without touching its target.
    const targetPath = join(dir, "link-target.json");
    const linkPath = join(dir, "note-link.json");
    writeFileSync(targetPath, "TARGET_ORIGINAL", { mode: 0o644 });
    symlinkSync(targetPath, linkPath);
    writeRunNote(linkPath, note);
    assert.equal(readFileSync(targetPath, "utf8"), "TARGET_ORIGINAL");
    assert.equal(lstatSync(linkPath).isSymbolicLink(), false);
    assert.equal(statSync(linkPath).mode & 0o777, 0o600);

    // F-T-039-803 (5): failed rename leaves no temporary file behind.
    const dirTarget = join(dir, "dir-target");
    mkdirSync(dirTarget);
    assert.throws(() => writeRunNote(dirTarget, note));
    assert.deepEqual(readdirSync(dir).filter((name) => name.endsWith(".tmp")), []);
  });

  it("readProcessStartTime reads field 22 after the last ')' even with spaces and brackets in comm", () => {
    const afterComm = [
      "S", "1", "2", "3", "4", "5", "6", "7", "8", "9",
      "10", "11", "12", "13", "14", "15", "16", "17", "18", "987654", "20",
    ].join(" ");
    const stat = `1234 (weird (proc) name) ${afterComm}`;
    assert.equal(readProcessStartTime(1234, () => stat), "987654");
    assert.equal(readProcessStartTime(1234, () => "malformed"), null);
    assert.equal(isSameProcess({ pid: 4001, startTime: "100", port: 0 }, () => "100"), true);
    assert.equal(isSameProcess({ pid: 4001, startTime: "100", port: 0 }, () => "999"), false);
    assert.equal(isSameProcess({ pid: 4001, startTime: "100", port: 0 }, () => null), false);
  });

  it("sanitizeText redacts secrets, JWTs, access_token, devkey/secret, handles, and non-127.0.0.1 IPs", () => {
    const cleaned = sanitizeText(
      "ok 127.0.0.1 bad 192.168.1.42 SERIAL1 eyJhbGciOiJIUzI1NiJ9.payload1234 access_token=tok123 devkey secret @alice_user",
      ["SERIAL1"],
    );
    assert.ok(cleaned.includes("127.0.0.1"));
    for (const forbidden of ["192.168.1.42", "SERIAL1", "eyJhbGciOiJIUzI1NiJ9", "tok123", "devkey", "secret", "@alice_user"]) {
      assert.ok(!cleaned.includes(forbidden), `leaked ${forbidden}: ${cleaned}`);
    }
  });

  it("dropIsolatedDatabase validates exact name and uses DROP DATABASE IF EXISTS", async () => {
    const queries: string[] = [];
    let ended = 0;
    const fakeAdmin = () => ({
      connect: async () => {},
      query: async (sql: string) => { queries.push(sql); },
      end: async () => { ended += 1; },
    });
    assert.equal(DB_NAME_RE.test(GOOD_DB), true);
    assert.equal(DB_NAME_RE.test(`${GOOD_DB}_extra`), false);
    assert.equal(DB_NAME_RE.test("yaarian_prod"), false);
    await assert.rejects(() => dropIsolatedDatabase("yaarian_prod", fakeAdmin), /unexpected name/);
    await assert.rejects(() => dropIsolatedDatabase(`${GOOD_DB}_extra`, fakeAdmin), /unexpected name/);
    await assert.rejects(() => dropIsolatedDatabase([GOOD_DB] as unknown as string, fakeAdmin), /unexpected name/);
    assert.deepEqual(queries, []);
    await dropIsolatedDatabase(GOOD_DB, fakeAdmin);
    assert.deepEqual(queries, [`DROP DATABASE IF EXISTS "${GOOD_DB}"`]);
    assert.equal(ended, 1);
  });

  it("withBackend keeps defaults, orders onDatabasePlanned before CREATE, and cleans up on throwing hooks", async () => {
    const envs: Record<string, string | undefined>[] = [];
    const events: string[] = [];
    let endedCount = 0;
    const children: Array<ReturnType<typeof makeFakeChild>> = [];
    const fakeSpawn = ((_cmd: string, _args: string[], opts: { env: Record<string, string | undefined> }) => {
      envs.push({ ...opts.env });
      const child = makeFakeChild(5123 + children.length);
      children.push(child);
      return child;
    }) as unknown as typeof import("node:child_process").spawn;
    const fakeAdmin = () => ({
      connect: async () => {},
      query: async (sql: string) => { events.push(`sql:${sql.split(" ")[0]}`); },
      end: async () => { endedCount += 1; },
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = makeFakeFetch();
    try {
      await withBackend(async () => {}, { spawnImpl: fakeSpawn, createAdminClient: fakeAdmin });
      await withBackend(async () => {}, {
        liveKitUrl: "ws://127.0.0.1:17880",
        warmupMinMessagesEach: "1",
        warmupMinAgeHours: "48",
        callRingTimeoutSeconds: "60",
        liveKitTokenTtlSeconds: "30",
        onDatabasePlanned: (db) => { events.push(`db:${db}`); },
        onProcessStarted: (pid) => { events.push(`pid:${pid}`); },
        spawnImpl: fakeSpawn,
        createAdminClient: fakeAdmin,
      });

      // onProcessStarted throws synchronously and asynchronously: child is still stopped and DB dropped.
      await assert.rejects(() => withBackend(async () => {}, {
        onProcessStarted: () => { throw new Error("sync-hook"); },
        spawnImpl: fakeSpawn,
        createAdminClient: fakeAdmin,
      }), /sync-hook/);
      await assert.rejects(() => withBackend(async () => {}, {
        onProcessStarted: async () => { throw new Error("async-hook"); },
        spawnImpl: fakeSpawn,
        createAdminClient: fakeAdmin,
      }), /async-hook/);
    } finally {
      globalThis.fetch = origFetch;
    }

    assert.equal(envs[0]!.NODE_ENV, "test");
    assert.equal(envs[0]!.DEPLOY_ENV, "test");
    assert.equal(envs[0]!.LIVEKIT_URL, "ws://localhost:7880");
    assert.equal(envs[0]!.WARMUP_MIN_MESSAGES_EACH, "2");
    assert.equal(envs[0]!.WARMUP_MIN_AGE_HOURS, "24");
    assert.equal(envs[0]!.CALL_RING_TIMEOUT_SECONDS, "2");
    assert.equal("LIVEKIT_TOKEN_TTL_SECONDS" in envs[0]!, false);

    assert.equal(envs[1]!.LIVEKIT_URL, "ws://127.0.0.1:17880");
    assert.equal(envs[1]!.WARMUP_MIN_MESSAGES_EACH, "1");
    assert.equal(envs[1]!.WARMUP_MIN_AGE_HOURS, "48");
    assert.equal(envs[1]!.CALL_RING_TIMEOUT_SECONDS, "60");
    assert.equal(envs[1]!.LIVEKIT_TOKEN_TTL_SECONDS, "30");

    const plannedIdx = events.findIndex((e) => e.startsWith("db:yaarian_e2e_"));
    assert.ok(plannedIdx !== -1);
    assert.equal(events[plannedIdx + 1], "sql:CREATE");
    assert.equal(endedCount, 4);
    assert.ok(children[2]!.killedWith.includes("SIGTERM"));
    assert.ok(children[3]!.killedWith.includes("SIGTERM"));
  });

  it("withBackend opens a fresh admin client when lost, keeps busy DROP errors single, and preserves stop/drop/run errors", async () => {
    const fakeSpawn = (() => makeFakeChild(6001)) as unknown as typeof import("node:child_process").spawn;
    const origFetch = globalThis.fetch;
    globalThis.fetch = makeFakeFetch();
    try {
      // Case 1: admin emits error during run -> fresh client drops the DB without unhandled crash.
      const clients: Array<{ queries: string[]; ended: boolean; emitError: (e: Error) => void }> = [];
      const lostAdmin = () => {
        const ee = new EventEmitter();
        const rec = { queries: [] as string[], ended: false, emitError: (e: Error) => ee.emit("error", e) };
        clients.push(rec);
        return {
          on: (ev: "error", fn: (e: Error) => void) => ee.on(ev, fn),
          connect: async () => {},
          query: async (sql: string) => { rec.queries.push(sql); },
          end: async () => { rec.ended = true; },
        };
      };
      await withBackend(async () => {
        clients[0]!.emitError(new Error("Connection terminated unexpectedly"));
      }, { spawnImpl: fakeSpawn, createAdminClient: lostAdmin });
      assert.equal(clients.length, 2);
      assert.match(clients[1]!.queries[0]!, /^DROP DATABASE "yaarian_e2e_/);
      assert.equal(clients[0]!.ended, true);
      assert.equal(clients[1]!.ended, true);

      // F-T-039-803 (6): error listener on the fresh admin client prevents uncaught crash.
      const freshClients: Array<{ emitError: (e: Error) => void }> = [];
      await withBackend(async () => {
        freshClients[0]!.emitError(new Error("lost-first"));
      }, {
        spawnImpl: fakeSpawn,
        createAdminClient: () => {
          const ee = new EventEmitter();
          freshClients.push({ emitError: (e: Error) => ee.emit("error", e) });
          return {
            on: (ev: "error", fn: (e: Error) => void) => ee.on(ev, fn),
            connect: async () => {},
            query: async (sql: string) => {
              if (sql.startsWith("DROP")) ee.emit("error", new Error("lost-fresh"));
            },
            end: async () => {},
          };
        },
      });

      // Case 2: busy DROP (55006) does NOT open a second admin client and names the database.
      let busyClients = 0;
      await assert.rejects(() => withBackend(async () => {}, {
        spawnImpl: fakeSpawn,
        createAdminClient: () => {
          busyClients += 1;
          return {
            connect: async () => {},
            query: async (sql: string) => {
              if (sql.startsWith("DROP")) throw Object.assign(new Error("busy"), { code: "55006" });
            },
            end: async () => {},
          };
        },
      }), /could not drop run-owned test database yaarian_e2e_/);
      assert.equal(busyClients, 1);

      // Case 3: stop throws AND drop fails -> DB drop still runs and AggregateError preserves both.
      let droppedAfterKillError = false;
      const throwingChild = () => makeFakeChild(6002, () => { throw new Error("kill-failed"); });
      await assert.rejects(() => withBackend(async () => {}, {
        spawnImpl: throwingChild as unknown as typeof import("node:child_process").spawn,
        createAdminClient: () => ({
          connect: async () => {},
          query: async (sql: string) => {
            if (sql.startsWith("DROP")) {
              droppedAfterKillError = true;
              throw new Error("drop-failed");
            }
          },
          end: async () => {},
        }),
      }), (err: unknown) => {
        assert.ok(err instanceof AggregateError);
        assert.equal(err.errors.length, 2);
        assert.match(err.message, /child process 6002 could not be stopped/);
        assert.match(err.message, /could not drop run-owned test database yaarian_e2e_[0-9a-f]{24}/);
        return true;
      });
      assert.equal(droppedAfterKillError, true);

      // Case 4 (F-T-039-801): run error with clean-up failures throws AggregateError
      // ordered [run, stop, drop], beginning with run message and naming the database.
      const primaryErr = new Error("primary-run-error");
      await assert.rejects(() => withBackend(async () => {
        throw primaryErr;
      }, {
        spawnImpl: throwingChild as unknown as typeof import("node:child_process").spawn,
        createAdminClient: () => ({
          connect: async () => {},
          query: async (sql: string) => { if (sql.startsWith("DROP")) throw new Error("drop-failed"); },
          end: async () => {},
        }),
      }), (err: unknown) => {
        assert.ok(err instanceof AggregateError);
        assert.equal(err.errors.length, 3);
        assert.strictEqual(err.errors[0], primaryErr);
        assert.match(err.errors[1] instanceof Error ? err.errors[1].message : "", /kill-failed/);
        assert.match(err.errors[2] instanceof Error ? err.errors[2].message : "", /yaarian_e2e_[0-9a-f]{24}/);
        assert.ok(err.message.startsWith("primary-run-error"));
        assert.match(err.message, /child process 6002 could not be stopped/);
        assert.match(err.message, /could not drop run-owned test database yaarian_e2e_[0-9a-f]{24}/);
        return true;
      });

      // Case 4c (F-T-039-862): run and drop fail, stop succeeds -> run error first and DB named.
      await assert.rejects(() => withBackend(async () => {
        throw primaryErr;
      }, {
        spawnImpl: fakeSpawn,
        createAdminClient: () => ({
          connect: async () => {},
          query: async (sql: string) => { if (sql.startsWith("DROP")) throw new Error("drop-failed"); },
          end: async () => {},
        }),
      }), (err: unknown) => {
        assert.ok(err instanceof AggregateError);
        assert.equal(err.errors.length, 2);
        assert.strictEqual(err.errors[0], primaryErr);
        assert.ok(err.message.startsWith("primary-run-error"));
        assert.match(err.message, /could not drop run-owned test database yaarian_e2e_[0-9a-f]{24}/);
        return true;
      });

      // Case 4b (F-T-039-801): run error with clean cleanup rethrows the exact same object.
      await assert.rejects(() => withBackend(async () => {
        throw primaryErr;
      }, {
        spawnImpl: fakeSpawn,
        createAdminClient: () => ({
          connect: async () => {},
          query: async () => {},
          end: async () => {},
        }),
      }), (err: unknown) => err === primaryErr);

      // F-T-039-803 (2) & F-T-039-861: stop error alone (good run, good drop) rejects and names child pid.
      await assert.rejects(() => withBackend(async () => {}, {
        spawnImpl: throwingChild as unknown as typeof import("node:child_process").spawn,
        createAdminClient: () => ({
          connect: async () => {},
          query: async () => {},
          end: async () => {},
        }),
      }), /child process 6002 could not be stopped.*kill-failed/);

      // F-T-039-803 (3): child exiting before /health is ready rejects instead of succeeding.
      const earlyExitSpawn = (() => {
        const child = makeFakeChild(6003);
        child.exitCode = 1;
        return child;
      }) as unknown as typeof import("node:child_process").spawn;
      await assert.rejects(() => withBackend(async () => {}, {
        spawnImpl: earlyExitSpawn,
        createAdminClient: () => ({
          connect: async () => {},
          query: async () => {},
          end: async () => {},
        }),
      }), /\/health never became ready/);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
