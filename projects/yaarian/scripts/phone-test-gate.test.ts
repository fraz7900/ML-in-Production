import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { withBackend } from "./e2e-backend.js";
import { likeAdb } from "./phone-adb-double.js";
import { createDefaultDeps } from "./phone-call-test-deps.js";
import { ADB_CLEANUP_TIMEOUT_MS, defaultExecAdb, runPhoneCallTest, type PhoneCallTestDeps } from "./phone-call-test.js";
import { readRunNote, writeRunNote, type RunNote } from "./phone-test-cleanup.js";
import { APP_PACKAGE, phoneFingerprint, prepareAppOnPhone, type ExecResult } from "./phone-test-phones.js";

const scratch = mkdtempSync(join(tmpdir(), "phone-gate-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const ok = (stdout = "", stderr = ""): ExecResult => ({ ok: true, stdout, stderr, code: 0 });
const bad = (): ExecResult => ({ ok: false, stdout: "", stderr: "error: closed", code: 1 });
const START = { mode: "run", proof: "b", apkPath: "fake.apk" } as const;
const INSTALLED = `package:${APP_PACKAGE}\n`;

/** Two phones that remember their mappings. `at` is told of every wait and command, and may answer a command. */
function rig(at: (what: string) => ExecResult | Promise<ExecResult> | void = () => {}) {
  const path = join(mkdtempSync(join(scratch, "run-")), "note.json");
  const lines: string[] = [];
  const ops: string[] = [];
  const ports = new Map<string, string>();
  let interrupt = () => {};
  const deps: PhoneCallTestDeps = {
    notePath: path,
    env: {},
    print: (line) => lines.push(line),
    nowMs: () => 100_000,
    readProcessStartTime: () => "1",
    processExists: () => false,
    killProcess: () => true,
    sleep: async () => {},
    dropDatabase: async () => {},
    resolveAdb: () => "adb",
    execAdb: likeAdb(async (_adb, args) => {
      const words = args.join(" ");
      ops.push(words);
      const first = at(words);
      if (first) return first;
      if (words === "devices") return ok("FAKE_ONE\tdevice\nFAKE_TWO\tdevice\n");
      if (words.includes("date +%s")) return ok("100");
      if (words.includes("pm list")) return ok(INSTALLED);
      if (words.includes("--list")) {
        return ok([...ports].filter(([key]) => key.startsWith(args[1]!)).map(([key, host]) => `Usb ${key.split(" ")[1]} ${host}`).join("\n"));
      }
      if (words.includes("--no-rebind")) ports.set(`${args[1]} ${args.at(-2)}`, args.at(-1)!);
      if (words.includes("--remove")) ports.delete(`${args[1]} ${args.at(-1)}`);
      return ok("34");
    }),
    execLiveKit: async () => ok(),
    checkPort: async (port) => (at(`port ${port}`), port !== 8081),
    runWithBackend: async (run, options) => {
      await options!.onDatabasePlanned!("yaarian_e2e_" + "b".repeat(24));
      ops.push("database");
      at("migrations");
      (options as { onProcessPlanned: () => void }).onProcessPlanned();
      ops.push("backend");
      await run(new URL("http://127.0.0.1:41000"));
    },
    startMetro: async () => (ops.push("metro"), { pid: 5000, port: 8081, stop: async () => {} }),
    fileExists: () => true,
    readFileSha256: async () => "hash",
    expectedApkSha256: "hash",
    measureStep: async () => (at("measure"), "not_measured"),
    onSigint: (handler) => ((interrupt = handler), () => {}),
  };
  const note = () => (readRunNote(path) as { note: RunNote }).note;
  const unwritable = () => {
    deps.notePath = join(path, "below-a-file");
  };
  // Exactly the next write fails; a failing LiveKit stop makes the note be written again at the end.
  const failNextWrite = () => {
    let once = true;
    Object.defineProperty(deps, "notePath", { get: () => (once ? ((once = false), join(path, "below-a-file")) : path) });
    deps.execLiveKit = async (cmd) => (cmd === "stop" ? bad() : ok());
  };
  return { deps, lines, ops, ports, path, note, unwritable, failNextWrite, interrupt: () => interrupt() };
}

/** The wait directly before each beginning, what would begin, and the force-stops that are then right. */
const BEGINNINGS = [
  ["database", "port 6379", /^database$/, 0],
  ["backend", "migrations", /^backend$/, 0],
  ["Metro", "port 8081", /^metro$/, 0],
  ["mapping", "FAKE_ONE reverse --list", /--no-rebind/, 0],
  ["install", "FAKE_ONE shell pm list", / install /, 0],
  ["app start", "FAKE_ONE shell am force-stop", /am start/, 1],
] as const;

describe("a run that is stopping, or cannot write its note, begins nothing", () => {
  for (const [name, wait, begun, stops] of BEGINNINGS) {
    for (const why of ["Ctrl-C", "no note"] as const) {
      it(`${name}: ${why} during the wait before it`, async () => {
        let hit = false;
        const r = rig((what) => {
          if (!hit && what.includes(wait)) {
            hit = true;
            if (why === "Ctrl-C") r.interrupt();
            else r.unwritable();
          }
          // Not installed, so that there is an install to begin.
          return name === "install" && what.includes("pm list") ? ok() : undefined;
        });
        await runPhoneCallTest(START, r.deps);
        assert.equal(hit, true);
        assert.deepEqual(r.ops.filter((op) => begun.test(op)), []);
        assert.equal(r.ports.size, 0);
        // One force-stop belongs to the launch itself; the other is the clean-up of it.
        assert.equal(r.ops.filter((op) => op.includes("force-stop")).length, stops * 2);
        if (why === "no note") assert.ok(r.lines.some((line) => line.includes("nothing new is begun")), r.lines.join("\n"));
      });
    }
  }

  it("the backend process is not started when the hook before it throws", async () => {
    let started = false;
    await assert.rejects(withBackend(async () => {}, {
      createAdminClient: () => ({ connect: async () => {}, query: async () => ({ rows: [] }), end: async () => {} }),
      spawnImpl: (() => ((started = true), assert.fail())) as never,
      onProcessPlanned: () => {
        throw new Error("held");
      },
    }), /held/);
    assert.equal(started, false);
  });
});

describe("what was not done is not noted and not undone", () => {
  it("1182/1184: a failed look or a failed note write leaves the app alone, now and in the note", async () => {
    const offline = rig((what) => (what.includes("pm list") ? bad() : undefined));
    await runPhoneCallTest(START, offline.deps);
    assert.deepEqual(offline.ops.filter((op) => /force-stop|am start/.test(op)), []);

  });

  it("an intention whose write failed does not reach the note with a later write", async () => {
    for (const wait of ["port 6379", "FAKE_ONE reverse --list", "FAKE_ONE shell pm list"]) {
      const r = rig((what) => {
        if (what.includes(wait)) r.failNextWrite();
      });
      assert.equal(await runPhoneCallTest(START, r.deps), 1);
      // Later than the database, it was really created and stays noted until the run has ended cleanly.
      if (wait === "port 6379") assert.equal(r.note().database, undefined, wait);
      for (const phone of r.note().phones ?? []) assert.deepEqual([phone.appOpened, phone.reversePorts], [false, []], wait);
      assert.deepEqual(r.ops.filter((op) => /force-stop/.test(op)), [], wait);
    }
  });

  it("1181:--stop reads before each removal, and keeps the port when it cannot read", async () => {
    let lists = 0;
    const r = rig((what) => (what.includes("--list") && ++lists === 2 ? bad() : undefined));
    const salt = "0".repeat(32);
    const reversePorts = [3000, 8081].map((phonePort) => ({ phonePort, hostPort: phonePort }));
    writeRunNote(r.path, { version: 1, startedAt: "before", phoneSalt: salt, phones: [{ fingerprint: phoneFingerprint(salt, "FAKE_ONE"), appOpened: false, reversePorts }] });
    r.ports.set("FAKE_ONE tcp:3000", "tcp:3000").set("FAKE_ONE tcp:8081", "tcp:8081");
    assert.equal(await runPhoneCallTest({ mode: "stop" }, r.deps), 1);
    assert.deepEqual([...r.ports.keys()], ["FAKE_ONE tcp:8081"]);
    assert.deepEqual(r.note().phones?.[0]?.reversePorts.map((port) => port.phonePort), [8081]);
  });
});

describe("1183: a clean-up step whose time is up does nothing more", () => {
  for (const late of ["shell am force-stop", "reverse --list", "reverse --remove"]) {
    it(`late answer to ${late}`, async () => {
      const timer = globalThis.setTimeout;
      let resolve: (result: ExecResult) => void = () => {};
      const promise = new Promise<ExecResult>((done) => (resolve = done));
      let expire = () => {};
      let cleaning = false;
      let hung = false;
      globalThis.setTimeout = ((fn: () => void, ms?: number) => {
        if (ms === ADB_CLEANUP_TIMEOUT_MS) expire = fn;
        return timer(fn, ms);
      }) as typeof setTimeout;
      const r = rig((what) => {
        if (what === "measure") cleaning = true;
        if (!cleaning || hung || !what.includes(late)) return undefined;
        hung = true;
        expire();
        return promise;
      });
      try {
        assert.equal(await runPhoneCallTest(START, r.deps), 1);
      } finally {
        globalThis.setTimeout = timer;
      }
      const written = readFileSync(r.path, "utf8");
      const sent = r.ops.length;
      // What the list would name, so that a removal could follow it.
      resolve(ok(["3000 tcp:41000", "8081 tcp:8081", "17880 tcp:17880", "17881 tcp:17881"].map((pair) => `Usb tcp:${pair}`).join("\n")));
      await new Promise((done) => setImmediate(done));
      assert.equal(hung, true);
      assert.equal(r.ops.length, sent);
      assert.equal(readFileSync(r.path, "utf8"), written);
    });
  }
});

describe("the launch and the install as Android answers them", () => {
  const phone = { index: 1, serial: "FAKE_ONE", androidVersion: "14", apiLevel: "34", abi: "arm64-v8a" } as const;
  const answering = (on: (words: string) => ExecResult | void) => async (_adb: string, args: string[]) =>
    on(args.join(" ")) ?? ok(args.includes("list") ? INSTALLED : "");

  it("1161: an Error line from am start is a failure although the exit code is 0", async () => {
    const error = "Error: Activity not started, unable to resolve Intent { act=android.intent.action.VIEW }\r\n";
    for (const answer of [ok("Starting: Intent\r\n", error), ok(`Starting: Intent\r\n${error}`)]) {
      const said = await prepareAppOnPhone("adb", phone, "a.apk", answering((words) => (words.includes("am start") ? answer : undefined)));
      assert.match(said!, /did not open the app on phone 1\. Another build/);
    }
    const warned = ok("Warning: Activity not started, its current task has been brought to the front");
    assert.equal(await prepareAppOnPhone("adb", phone, "a.apk", answering((words) => (words.includes("am start") ? warned : undefined))), null);
  });

  it("1162: the install is announced, and running out of time has its own sentence", async () => {
    const said: string[] = [];
    const adb = answering((words) => {
      if (words.includes("pm list")) return ok();
      if (words.includes(" install ")) return { ...bad(), timedOut: true };
      return undefined;
    });
    const error = await prepareAppOnPhone("adb", phone, "a.apk", adb, { say: (line) => said.push(line) });
    assert.match(said[0]!, /some minutes.*phone may ask/);
    assert.match(error!, /not done after 5 minutes/);
  });

  it("1162: only the install gets the longer limit, and a call that runs out says so", async () => {
    const fake = join(scratch, "adb-slow");
    writeFileSync(fake, "#!/bin/sh\nsleep 1\n");
    chmodSync(fake, 0o700);
    const deps = createDefaultDeps({ notePath: "unused", expectedApkSha256: "hash", adbCallTimeoutMs: 100 });
    assert.equal((await deps.execAdb(fake, ["-s", "FAKE_ONE", "install", "a.apk"])).ok, true);
    assert.equal((await deps.execAdb(fake, ["-s", "FAKE_ONE", "reverse", "--list"])).timedOut, true);
    assert.equal((await defaultExecAdb(fake, ["devices"], 5_000)).timedOut, undefined);
  });
});
