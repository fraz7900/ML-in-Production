import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, readFileSync, statSync, truncateSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import { withBackend } from "../../scripts/e2e-backend.js";
import {
  CleanupStack, DB_NAME_RE, isSameProcess, readProcessStartTime, readRunNote, sanitizeText, writeRunNote,
} from "../../scripts/phone-test-cleanup.js";

const scratch = fileURLToPath(new URL("./scratch/", import.meta.url));
mkdirSync(scratch, { recursive: true });

describe("CleanupStack", () => {
  it("an entry added while the clean-up runs is run or named as a leftover", async () => {
    const stack = new CleanupStack();
    let late = false;
    stack.push("a", async () => { stack.push("late", async () => { late = true; }, "cmd-late"); }, "cmd-a");
    const left = await stack.runAll();
    const again = await stack.runAll();
    assert.ok(late || left.length > 0 || again.length > 0, "late entry neither run nor named");
  });
  it("an entry added after the clean-up is run by the next call", async () => {
    const stack = new CleanupStack();
    await stack.runAll();
    let ran = false;
    stack.push("b", async () => { ran = true; }, "cmd-b");
    const left = await stack.runAll();
    assert.ok(ran || left.length > 0, "entry neither run nor named");
  });
  it("a hanging entry does not keep the others from running", async () => {
    const stack = new CleanupStack();
    let ran = false;
    stack.push("first", async () => { ran = true; }, "cmd-first");
    stack.push("hang", () => new Promise<void>(() => {}), "cmd-hang");
    await Promise.race([stack.runAll(), delay(1_500)]);
    assert.ok(ran, "entry below the hanging one never ran");
  });
  it("a synchronous throw is a leftover and the others run", async () => {
    const stack = new CleanupStack();
    let ran = false;
    stack.push("first", async () => { ran = true; }, "c1");
    stack.push("sync", () => { throw new Error("x"); }, "c2");
    assert.deepEqual(await stack.runAll(), [{ label: "sync", command: "c2" }]);
    assert.ok(ran);
  });
});

describe("note", () => {
  const path = join(scratch, "note.json");
  it("a half written note is not the same as no note", () => {
    writeRunNote(path, { version: 1, startedAt: "x", database: "yaarian_e2e_0123456789abcdef01234567" });
    truncateSync(path, 40);
    let result: unknown = "threw";
    try { result = readRunNote(path); } catch { /* a throw is a clear signal too */ }
    assert.notDeepEqual(result, readRunNote(join(scratch, "missing.json")));
  });
  it("fields of the wrong type are refused", () => {
    writeFileSync(path, JSON.stringify({ version: 1, backend: "x", metro: true, reversePorts: "abc", database: 5 }));
    const note = readRunNote(path);
    assert.equal(note, null, `accepted: ${JSON.stringify(note)}`);
  });
  it("wrong types never match a process", () => {
    for (const record of ["x", true, 5, {}, { pid: null, startTime: null }, { pid: -1, startTime: "" }, { pid: 0, startTime: "" }]) {
      assert.equal(isSameProcess(record as never), false, JSON.stringify(record));
    }
  });
  it("an existing 0644 note ends at 0600", () => {
    writeFileSync(path, "old"); chmodSync(path, 0o644);
    writeRunNote(path, { version: 1, startedAt: "x" });
    assert.equal(statSync(path).mode & 0o777, 0o600);
  });
  it("database name guard", () => {
    const good = "yaarian_e2e_0123456789abcdef01234567";
    for (const bad of [`${good}\n`, `${good}"`, good.toUpperCase(), `x${good}`, "postgres", "yaarian", ""]) {
      assert.equal(DB_NAME_RE.test(bad), false, JSON.stringify(bad));
    }
  });
});

describe("process start time", () => {
  it("own process, a name with brackets and spaces, missing", async () => {
    const own = readFileSync("/proc/self/stat", "utf8");
    assert.equal(readProcessStartTime(process.pid), own.slice(own.lastIndexOf(")") + 2).split(" ")[19]);
    const child = spawn(process.execPath, ["-e", "process.title='a) S 1 (b c'; setTimeout(()=>{}, 5000)"], { stdio: "ignore" });
    const before = readProcessStartTime(child.pid!);
    await delay(700);
    const comm = readFileSync(`/proc/${child.pid}/comm`, "utf8");
    const after = readProcessStartTime(child.pid!);
    child.kill("SIGKILL");
    console.log("comm", JSON.stringify(comm), before, after);
    assert.match(String(after), /^\d{4,}$/);
    assert.equal(after, before);
    assert.equal(readProcessStartTime(2 ** 30), null);
  });
});

describe("withBackend hooks, doubles", () => {
  it("a throw in onDatabasePlanned: no client, no database, no child", async () => {
    let clients = 0; let spawns = 0;
    await assert.rejects(withBackend(async () => {}, {
      onDatabasePlanned: () => { throw new Error("hook"); },
      createAdminClient: () => { clients++; throw new Error("no"); },
      spawnImpl: (() => { spawns++; throw new Error("no"); }) as never,
    }), /hook/);
    assert.deepEqual([clients, spawns], [0, 0]);
  });
  it("a synchronous throw of spawn drops the database", async () => {
    const queries: string[] = []; let ended = 0;
    await assert.rejects(withBackend(async () => {}, {
      createAdminClient: () => ({ connect: async () => {}, query: async (s: string) => { queries.push(s.split(" ")[0]!); }, end: async () => { ended++; } }),
      spawnImpl: (() => { throw new Error("spawn"); }) as never,
    }), /spawn/);
    assert.deepEqual(queries, ["CREATE", "DROP"]); assert.equal(ended, 1);
  });
});

it("sanitizeText: what gets through (prints only)", () => {
  const lines = [
    "candidate fe80::1c2d:3eff:fe4a:5b6c port 7881", "listening [2001:db8::42]:17881", "Authorization: Bearer 9f8a7b6c5d4e3f2a1b0c",
    '{"access_token":"opaque123456"}', "?access_token%3Dopaque123456&x=1", "secret: s3cr3tvalue", "secret=s3cr3tvalue", "API Secret: abcDEF",
    "handle=alice_user", '"participant":"alice_user"', "BT device 'Sara Buds' AA:BB:CC:DD:EE:FF", "/home/someone/projects/x.ts",
    "device R58M123ABC not found", "@livekit/react-native 2.1.0", "node_modules/@expo/metro-config", "version 14.0.0.1",
    "listening 0.0.0.0:8081", "http://127.0.0.1:8081", "npx tsx scripts/phone-call-test.ts --stop", "bash scripts/phone-test-livekit.sh stop",
    "adb reverse --remove tcp:17880", "WARNING: the LiveKit log contains a token", "serial R58m123abc",
  ];
  for (const line of lines) console.log(line === sanitizeText(line, ["R58M123ABC"]) ? "SAME   " : "CHANGED", line, "=>", sanitizeText(line, ["R58M123ABC"]));
});
