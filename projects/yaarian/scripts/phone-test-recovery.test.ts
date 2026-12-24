import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";

import { likeAdb } from "./phone-adb-double.js";
import { runPhoneCallTest, type PhoneCallTestDeps } from "./phone-call-test.js";
import { readRunNote, writeRunNote, type RunNote } from "./phone-test-cleanup.js";
import { APP_PACKAGE, phoneFingerprint, type ExecResult } from "./phone-test-phones.js";
import { METRO_LOG_PATH } from "./phone-test-servers.js";

const scratch = mkdtempSync(join(tmpdir(), "phone-recovery-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const DB = `yaarian_e2e_${"b".repeat(24)}`;
const ok = (stdout = ""): ExecResult => ({ ok: true, stdout, stderr: "", code: 0 });
const bad = (): ExecResult => ({ ok: false, stdout: "", stderr: "error: closed", code: 1 });
const SALT = "0".repeat(32);
const START = { mode: "run", proof: "b", apkPath: "fake.apk" } as const;
const STOP = { mode: "stop" } as const;

/** Two phones that remember their mappings; `on` may answer a command first. */
function rig(on: (words: string) => ExecResult | void = () => {}) {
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
    killProcess: () => (ops.push("signal"), true),
    sleep: async () => {},
    dropDatabase: async () => void ops.push("drop"),
    resolveAdb: () => "adb",
    execAdb: likeAdb(async (_adb, args) => {
      const words = args.join(" ");
      ops.push(words);
      const first = on(words);
      if (first) return first;
      if (words === "devices") return ok("FAKE_ONE\tdevice\nFAKE_TWO\tdevice\n");
      if (words.includes("date +%s")) return ok("100");
      if (words.includes("pm list")) return ok(`package:${APP_PACKAGE}\n`);
      if (words.includes("--list")) {
        return ok([...ports].filter(([key]) => key.startsWith(args[1]!)).map(([key, host]) => `Usb ${key.split(" ")[1]} ${host}`).join("\n"));
      }
      if (words.includes("--no-rebind")) ports.set(`${args[1]} ${args.at(-2)}`, args.at(-1)!);
      if (words.includes("--remove")) ports.delete(`${args[1]} ${args.at(-1)}`);
      return ok("34");
    }),
    execLiveKit: async () => ok(),
    checkPort: async (port) => port !== 8081,
    runWithBackend: async (run) => run(new URL("http://127.0.0.1:41000")),
    startMetro: async () => ({ pid: 5000, port: 8081, stop: async () => {} }),
    fileExists: () => true,
    readFileSha256: async () => "hash",
    expectedApkSha256: "hash",
    measureStep: async () => "not_measured",
    onSigint: (handler) => ((interrupt = handler), () => {}),
  };
  const phoneWork = () => {
    const read = readRunNote(path);
    return read.status === "ok" ? (read.note.phones ?? []).flatMap((p) => [...(p.appOpened ? ["app"] : []), ...p.reversePorts.map((r) => r.phonePort)]) : [];
  };
  const note = () => {
    const read = readRunNote(path);
    assert.equal(read.status, "ok");
    return (read as { note: RunNote }).note;
  };
  const seed = (over: Partial<RunNote>) => writeRunNote(path, { version: 1, startedAt: "before", ...over });
  return { deps, lines, ops, ports, path, note, seed, phoneWork, interrupt: () => interrupt() };
}
const acts = (ops: string[]) => ops.filter((op) => /force-stop|--remove/.test(op));

describe("cleanup and --stop only touch what is still this run's", () => {
  it("902: a mapping that leads elsewhere now is left alone", async () => {
    const r = rig();
    r.deps.measureStep = async () => {
      r.ports.set("FAKE_ONE tcp:8081", "tcp:9999");
      return "not_measured";
    };
    await runPhoneCallTest(START, r.deps);
    assert.deepEqual([...r.ports], [["FAKE_ONE tcp:8081", "tcp:9999"]]);
  });

  it("1625: after a run that was recording, --stop does not say that everything is stopped", async () => {
    const r = rig();
    r.seed({ database: DB, recording: true });
    assert.equal(await runPhoneCallTest(STOP, r.deps), 0);
    assert.match(r.lines.join("\n"), /was recording.*adb logcat.*may still run.*[Uu]nplug/s);
    assert.match(r.lines.at(-1)!, /this computer can stop is stopped\. Still to do: unplug each phone once\./);
  });

  it("903: a second --stop, or one beside a run, says so and does nothing", async () => {
    const r = rig();
    r.seed({ database: DB });
    let resume = () => {};
    let entered = () => {};
    const inside = new Promise<void>((done) => (entered = done));
    const gate = new Promise<void>((done) => (resume = done));
    const slow = runPhoneCallTest(STOP, { ...r.deps, dropDatabase: async () => (entered(), await gate) });
    await inside;
    assert.equal(await runPhoneCallTest(STOP, r.deps), 1);
    assert.match(r.lines.at(-1)!, /still running in another window/);
    assert.deepEqual(r.ops, []);
    resume();
    assert.equal(await slow, 0);
    assert.equal(await runPhoneCallTest(STOP, r.deps), 0);
  });

  it("904: what was cleaned leaves the note, so a later --stop does only the rest", async () => {
    const r = rig();
    r.deps.runWithBackend = async (run, options) => {
      await options?.onDatabasePlanned?.(DB);
      await run(new URL("http://127.0.0.1:41000"));
      throw new Error(`could not drop run-owned test database ${DB}`);
    };
    await runPhoneCallTest(START, r.deps);
    assert.deepEqual(r.phoneWork(), []);
    r.ports.set("FAKE_ONE tcp:8081", "tcp:8081");
    r.ops.length = 0;
    assert.equal(await runPhoneCallTest(STOP, { ...r.deps, readProcessStartTime: () => null }), 0);
    assert.deepEqual(acts(r.ops), []);
  });

  it("904: a --stop that fails or breaks off keeps only what it did not do", async () => {
    for (const fail of ["answer", "throw"] as const) {
      const r = rig((words) => {
        if (!words.includes("--remove tcp:8081")) return;
        if (fail === "throw") throw new Error("broken off");
        return bad();
      });
      const reversePorts = [3000, 8081].map((phonePort) => ({ phonePort, hostPort: phonePort, state: "made" as const }));
      r.seed({ phoneSalt: SALT, phones: [{ fingerprint: phoneFingerprint(SALT, "FAKE_ONE"), appOpened: true, appState: "made", reversePorts }] });
      r.ports.set("FAKE_ONE tcp:3000", "tcp:3000").set("FAKE_ONE tcp:8081", "tcp:8081");
      const stopped = runPhoneCallTest(STOP, r.deps);
      if (fail === "throw") await assert.rejects(stopped, /broken off/);
      else assert.equal(await stopped, 1);
      assert.deepEqual(r.phoneWork(), [8081], fail);
    }
  });

  it("905: after Ctrl-C the running command ends and nothing new is begun", async () => {
    for (const [at, never] of [
      ["FAKE_ONE install", /am start|FAKE_TWO (install|shell am)/],
      // The last command of a phone: the next phone is not marked as opened, so its app is not stopped either.
      ["FAKE_ONE shell am start", /FAKE_TWO shell (am|pm)/],
      ["FAKE_ONE reverse --no-rebind tcp:3000", /tcp:8081 tcp|FAKE_TWO reverse|curl/],
      ["FAKE_ONE shell getprop ro.build.version.sdk", /ro.product|FAKE_TWO|reverse/],
    ] as const) {
      const r = rig((words) => {
        if (words.includes(at)) r.interrupt();
        if (words.includes("pm list")) return ok();
      });
      await runPhoneCallTest(START, r.deps);
      assert.ok(r.ops.some((op) => op.includes(at)), at);
      assert.deepEqual(r.ops.filter((op) => never.test(op)), [], at);
      assert.equal(r.ports.size, 0, at);
    }
  });

  it("907: a backend that cannot be ruled out keeps the database; an untracked Metro does not", async () => {
    for (const [label, drops] of [["Backend", 0], ["Metro", 1]] as const) {
      const r = rig();
      r.seed({ untracked: [{ label, pid: 3001 }], database: DB });
      assert.equal(await runPhoneCallTest(STOP, { ...r.deps, processExists: () => true }), 1);
      assert.equal(r.ops.filter((op) => op === "drop").length, drops, label);
    }
  });

  it("910: the screen names the log without the home path", async () => {
    const r = rig();
    r.deps.startMetro = async () => {
      throw new Error("Metro exited before listening");
    };
    await runPhoneCallTest(START, { ...r.deps, metroLogPath: METRO_LOG_PATH });
    const step = r.lines.find((line) => line.startsWith("Step 4:"))!;
    assert.match(step, /Check data\/phone-test-metro\.log and/);
    assert.ok(!step.includes(METRO_LOG_PATH));
  });

  it("911: a note that cannot be written stops the run before the next mapping or app start", async () => {
    for (const [at, never] of [["FAKE_ONE reverse --list", /--no-rebind/], ["FAKE_ONE reverse --no-rebind tcp:3000", /tcp:8081 tcp/], ["FAKE_TWO shell curl", /pm list|am start/]] as const) {
      const r = rig((words) => {
        // A file cannot have children, so every write from here on fails.
        if (words.includes(at)) r.deps.notePath = join(r.path, "unwritable");
      });
      mkdirSync(join(r.path, ".."), { recursive: true });
      assert.equal(await runPhoneCallTest(START, r.deps), 1);
      assert.deepEqual(r.ops.filter((op) => never.test(op)), [], at);
      assert.ok(r.lines.some((line) => line.includes("could not write the run note")), at);
      assert.equal(r.ports.size, 0, at);
    }
  });

  it("912: a start time that cannot be read is unknown, not gone", async () => {
    for (const readable of [0, 1]) {
      const r = rig();
      r.seed({ backend: { pid: 5001, startTime: "123", port: 12_345 }, database: DB });
      let reads = 0;
      let now = 0;
      const code = await runPhoneCallTest(STOP, {
        ...r.deps,
        readProcessStartTime: () => (reads++ < readable ? "123" : null),
        processExists: () => true,
        nowMs: () => (now += 6_000),
      });
      assert.equal(code, 1);
      assert.equal(r.note().stopped, undefined);
      assert.deepEqual(r.ops, readable ? ["signal"] : []);
      assert.ok(r.lines.some((line) => line.includes(`Database ${DB}: kept`)));
    }
  });
});
