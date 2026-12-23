import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { withBackend } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/scripts/e2e-backend.ts";
import {
  CleanupStack,
  DB_NAME_RE,
  dropIsolatedDatabase,
  isSameProcess,
  readRunNote,
  sanitizeText,
  writeRunNote,
} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-201-review-opus/projects/yaarian/scripts/phone-test-cleanup.ts";

function rmSync(path: string, opts: {recursive:boolean;force:boolean}) {
  if (opts.recursive && existsSync(join(path, "another-run.txt"))) console.log("INTERCEPTED recursive cleanup of directory with pre-existing sentinel", path);
}
const yaarianDir = fileURLToPath(new URL("../", import.meta.url));
const scratchRoot = join(yaarianDir, "data", "s4-3a-test-scratch");
const GOOD_DB = "yaarian_e2e_0123456789abcdef01234567";

function makeFakeChild(pid: number) {
  const emitter = new EventEmitter() as EventEmitter & {
    pid: number;
    exitCode: number | null;
    signalCode: NodeJS.Signals | null;
    kill: (sig?: NodeJS.Signals) => boolean;
  };
  emitter.pid = pid;
  emitter.exitCode = null;
  emitter.signalCode = null;
  emitter.kill = (sig?: NodeJS.Signals) => {
    emitter.signalCode = sig ?? "SIGTERM";
    emitter.exitCode = 0;
    queueMicrotask(() => emitter.emit("exit", 0, emitter.signalCode));
    return true;
  };
  return emitter;
}

beforeEach(() => mkdirSync(scratchRoot, { recursive: true }));
afterEach(() => rmSync(scratchRoot, { recursive: true, force: true }));

describe("phone-test-cleanup (T-039 S4.3a)", () => {
  it("CleanupStack runs backwards, each entry once, concurrent calls share one run, failures return leftovers", async () => {
    const stack = new CleanupStack();
    const order: string[] = [];
    stack.push("first", async () => { order.push("first"); }, "cmd1");
    stack.push("second", async () => { order.push("second"); throw new Error("boom"); }, "cmd2");
    stack.push("third", async () => { order.push("third"); }, "cmd3");
    const [a, b] = await Promise.all([stack.runAll(), stack.runAll()]);
    assert.deepEqual(order, ["third", "second", "first"]);
    assert.deepEqual(a, [{ label: "second", command: "cmd2" }]);
    assert.deepEqual(b, a);
  });

  it("writes and reads RunNote with mode 0600 and detects reused PIDs via startTime", () => {
    const notePath = join(scratchRoot, "phone-call-test.json");
    writeRunNote(notePath, {
      version: 1,
      startedAt: "2026-12-23T00:00:00.000Z",
      database: GOOD_DB,
      backend: { pid: 4001, startTime: "100", port: 43210 },
    });
    assert.equal(statSync(notePath).mode & 0o777, 0o600);
    assert.equal(readRunNote(notePath)?.database, GOOD_DB);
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

  it("dropIsolatedDatabase validates name and drops only matching databases", async () => {
    const queries: string[] = [];
    const fakeAdmin = () => ({
      connect: async () => {},
      query: async (sql: string) => { queries.push(sql); },
      end: async () => {},
    });
    assert.equal(DB_NAME_RE.test(GOOD_DB), true);
    assert.equal(DB_NAME_RE.test("yaarian_prod"), false);
    await assert.rejects(() => dropIsolatedDatabase("yaarian_prod", fakeAdmin), /unexpected name/);
    assert.deepEqual(queries, []);
    await dropIsolatedDatabase(GOOD_DB, fakeAdmin);
    assert.deepEqual(queries, [`DROP DATABASE "${GOOD_DB}"`]);
  });

  it("withBackend keeps exact defaults and fires onDatabasePlanned/onProcessStarted hooks with custom env", async () => {
    const envs: Record<string, string | undefined>[] = [];
    const hooks: string[] = [];
    const queries: string[] = [];
    const fakeSpawn = ((_cmd: string, _args: string[], opts: { env: Record<string, string | undefined> }) => {
      envs.push({ ...opts.env });
      return makeFakeChild(5123);
    }) as unknown as typeof import("node:child_process").spawn;
    const fakeAdmin = () => ({
      connect: async () => {},
      query: async (sql: string) => { queries.push(sql); },
      end: async () => {},
    });

    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    })) as typeof fetch;
    try {
      await withBackend(async () => {}, { spawnImpl: fakeSpawn, createAdminClient: fakeAdmin });
      await withBackend(async () => {}, {
        liveKitUrl: "ws://127.0.0.1:17880",
        warmupMinMessagesEach: "1",
        callRingTimeoutSeconds: "60",
        liveKitTokenTtlSeconds: "30",
        onDatabasePlanned: (db) => { hooks.push(`db:${db}`); },
        onProcessStarted: (pid) => { hooks.push(`pid:${pid}`); },
        spawnImpl: fakeSpawn,
        createAdminClient: fakeAdmin,
      });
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
    assert.equal(envs[1]!.CALL_RING_TIMEOUT_SECONDS, "60");
    assert.equal(envs[1]!.LIVEKIT_TOKEN_TTL_SECONDS, "30");
    assert.match(hooks[0]!, /^db:yaarian_e2e_[0-9a-f]{24}$/);
    assert.equal(hooks[1], "pid:5123");
    assert.equal(queries.length, 4);
  });
});
