import assert from "node:assert/strict";
import { once } from "node:events";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";

import { withBackend } from "./e2e-backend.js";
import { likeAdb } from "./phone-adb-double.js";
import { createDefaultDeps } from "./phone-call-test-deps.js";
import { ADB_CLEANUP_TIMEOUT_MS, defaultExecAdb, runPhoneCallTest, type PhoneCallTestDeps } from "./phone-call-test.js";
import { readRunNote, writeRunNote, type RunNote } from "./phone-test-cleanup.js";
import { trackAdb } from "./phone-test-guard.js";
import { APP_PACKAGE, phoneFingerprint, prepareAppOnPhone, type ExecResult } from "./phone-test-phones.js";
import { startMetroProcess } from "./phone-test-servers.js";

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
  const handlers = new Set<() => void>();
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
    execLiveKit: async (cmd) => (cmd === "start" && (ops.push("livekit"), at("livekit")), ok()),
    checkPort: async (port) => (at(`port ${port}`), port !== 8081),
    runWithBackend: async (run, options) => {
      await options!.onDatabasePlanned!("yaarian_e2e_" + "b".repeat(24));
      at("connect");
      options!.onDatabaseCreating?.();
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
    onSigint: (handler) => (handlers.add(handler), () => void handlers.delete(handler)),
  };
  const note = () => (readRunNote(path) as { note: RunNote }).note;
  // Below a file, so that it cannot be written also before the first note.
  const unwritable = () => {
    const file = `${path}.in-the-way`;
    writeFileSync(file, "");
    deps.notePath = join(file, "note.json");
  };
  // Exactly the next write fails; a failing LiveKit stop makes the note be written again at the end.
  const failNextWrite = () => {
    let once = true;
    Object.defineProperty(deps, "notePath", { get: () => (once ? ((once = false), join(path, "below-a-file")) : path) });
    deps.execLiveKit = async (cmd) => (cmd === "stop" ? bad() : ok());
  };
  return { deps, lines, ops, ports, path, note, unwritable, failNextWrite, interrupt: () => [...handlers].forEach((handler) => handler()) };
}

/** The wait directly before each beginning, what would begin, and the force-stops that are then right. */
const BEGINNINGS = [
  ["database", "port 6379", /^database$/, 0],
  ["database, the connection standing,", "connect", /^database$/, 0],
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

/** An admin connection to Postgres that does what `on` says, and notes each query. */
function admin(on: (at: "connect" | "query") => void) {
  const queries: string[] = [];
  const client = {
    connect: async () => on("connect"),
    query: async (sql: string) => {
      queries.push(sql);
      if (sql.startsWith("CREATE")) on("query");
    },
    end: async () => {},
  };
  return { queries, client };
}

/** The real `withBackend` in the rig, so that its own order of waits is what is tested. */
function realBackend(r: ReturnType<typeof rig>, client: ReturnType<typeof admin>["client"]) {
  r.deps.runWithBackend = (run, options) => withBackend(run, {
    ...options,
    createAdminClient: () => client,
    spawnImpl: (() => assert.fail("no server may be started")) as never,
  });
}

describe("every wait, and the database (F-T-039-905, 911, 1321, 1345)", () => {
  const BEGUN = /^(livekit|database|backend|metro)$|--no-rebind| install |am start/;

  it("Ctrl-C or an unwritable note at any wait of a run begins nothing more", async () => {
    let waits = 0;
    const notInstalled = (what: string) => (what.includes("pm list") ? ok() : undefined);
    await runPhoneCallTest(START, rig((what) => (waits++, notInstalled(what))).deps);
    assert.ok(waits > 30, String(waits));
    for (let n = 0; n < waits; n++) {
      for (const why of ["Ctrl-C", "no note"] as const) {
        let count = 0;
        let sent = Number.MAX_SAFE_INTEGER;
        let where = "";
        const r = rig((what) => {
          if (count++ === n) {
            [sent, where] = [r.ops.length, what];
            if (why === "Ctrl-C") r.interrupt();
            else r.unwritable();
          }
          return notInstalled(what);
        });
        await runPhoneCallTest(START, r.deps);
        assert.deepEqual(r.ops.slice(sent).filter((op) => BEGUN.test(op)), [], `${why} at wait ${n}: ${where}`);
      }
    }
  });

  for (const why of ["Ctrl-C", "no note"] as const) {
    it(`1321: ${why} while the database connection opens sends no CREATE`, async () => {
      const r = rig();
      const db = admin((at) => {
        if (at === "connect") (why === "Ctrl-C" ? r.interrupt : r.unwritable)();
      });
      realBackend(r, db.client);
      assert.equal(await runPhoneCallTest(START, r.deps), 1);
      assert.deepEqual(db.queries, []);
    });
  }

  it("1345: a lost answer to CREATE keeps the name, says it may be there, and --stop drops it", async () => {
    const r = rig();
    const db = admin((at) => {
      if (at === "query") throw new Error("Connection terminated unexpectedly");
    });
    realBackend(r, db.client);
    assert.equal(await runPhoneCallTest(START, r.deps), 1);
    const name = /"(yaarian_e2e_[0-9a-f]{24})"/.exec(db.queries[0]!)![1]!;
    assert.equal(r.note().database, name);
    assert.ok(r.lines.some((line) => line.startsWith(`Leftover: Database ${name} (perhaps there`)), r.lines.join("\n"));
    const dropped: string[] = [];
    r.deps.dropDatabase = async (database) => void dropped.push(database);
    assert.equal(await runPhoneCallTest({ mode: "stop" }, r.deps), 0);
    assert.deepEqual(dropped, [name]);
  });

  it("1345: a connection that never stood leaves no database behind", async () => {
    const r = rig();
    realBackend(r, admin((at) => {
      if (at === "connect") throw new Error("refused");
    }).client);
    assert.equal(await runPhoneCallTest(START, r.deps), 1);
    assert.equal(r.note().stopped, true);
    assert.ok(r.lines.some((line) => line.includes("could not reach shared Postgres")));
  });
});

describe("a port that another program took (F-T-039-1341)", () => {
  it("is not removed after adb refused to take it", async () => {
    const r = rig((what) => {
      if (!what.startsWith("-s FAKE_ONE reverse --no-rebind tcp:8081")) return undefined;
      r.ports.set("FAKE_ONE tcp:8081", "tcp:8081");
      return { ...bad(), stderr: "adb: error: cannot rebind existing socket\n" };
    });
    assert.equal(await runPhoneCallTest(START, r.deps), 1);
    assert.deepEqual([...r.ports.keys()], ["FAKE_ONE tcp:8081"]);
    assert.ok(r.lines.some((line) => line.includes("something else mapped it just now")), r.lines.join("\n"));
  });
});

/** A note with one phone that has the app open and two ports, as after a run that was killed. */
function leftBehind(r: ReturnType<typeof rig>) {
  const salt = "0".repeat(32);
  const reversePorts = [3000, 8081].map((phonePort) => ({ phonePort, hostPort: phonePort }));
  const phones = [{ fingerprint: phoneFingerprint(salt, "FAKE_ONE"), appOpened: true, reversePorts }];
  writeRunNote(r.path, { version: 1, startedAt: "2026-12-23T15:04:00", phoneSalt: salt, phones });
  r.ports.set("FAKE_ONE tcp:3000", "tcp:3000").set("FAKE_ONE tcp:8081", "tcp:8081");
}

/** The folder of the note refuses every write from now on; reading still works. */
const lock = (r: ReturnType<typeof rig>) => chmodSync(join(r.path, ".."), 0o500);
const unlock = (r: ReturnType<typeof rig>) => chmodSync(join(r.path, ".."), 0o700);
const acts = (ops: string[]) => ops.filter((op) => /force-stop|--remove/.test(op));

describe("--stop acts only when it can write down what it did (F-T-039-1344)", () => {
  it("says from when the run was before it touches a phone", async () => {
    const r = rig((what) => {
      if (what.includes("force-stop")) assert.ok(r.lines.some((line) => line.includes("run that began 2026-12-23 15:04")), r.lines.join("\n"));
    });
    leftBehind(r);
    assert.equal(await runPhoneCallTest({ mode: "stop" }, r.deps), 0);
    assert.equal(acts(r.ops).length, 3);
  });

  it("is not ended by Ctrl-C while a command to a phone is out, and says so", async () => {
    const r = rig((what) => {
      if (what.includes("force-stop")) r.interrupt();
    });
    leftBehind(r);
    assert.equal(await runPhoneCallTest({ mode: "stop" }, r.deps), 0);
    assert.ok(r.lines.some((line) => line.includes("--stop is cleaning up the phones and ends by itself")), r.lines.join("\n"));
  });

  for (const [at, sent, said] of [
    ["before anything", 0, /so --stop changed nothing/],
    ["devices", 0, /Already done on the phones: nothing\. Check/],
    ["force-stop", 1, /Already done on the phones: closed the app on phone 1\. The note does not show the last/],
    ["--remove tcp:3000", 2, /closed the app on phone 1, removed port 3000 on phone 1\. The note does not show the last/],
  ] as const) {
    it(`stops at the first write that fails: ${at}`, async () => {
      const r = rig((what) => {
        if (what.includes(at)) lock(r);
      });
      leftBehind(r);
      if (at === "before anything") lock(r);
      try {
        assert.equal(await runPhoneCallTest({ mode: "stop" }, r.deps), 1);
      } finally {
        unlock(r);
      }
      assert.equal(acts(r.ops).length, sent, r.ops.join("\n"));
      assert.ok(r.lines.some((line) => said.test(line)), r.lines.join("\n"));
      assert.notEqual(r.note().stopped, true);
    });
  }
});

describe("one phone belongs to one run (F-T-039-1322, 1342, 1343)", () => {
  const computer = () => `test-${process.pid}-${Math.random().toString(36).slice(2)}`;

  it("an old note of another folder does not close a run that is going", async () => {
    const lockName = computer();
    let end: () => void = () => {};
    let reached: () => void = () => {};
    const measuring = new Promise<void>((done) => (reached = done));
    const live = rig();
    live.deps.lockName = lockName;
    live.deps.measureStep = () => new Promise((done) => ((end = () => done("not_measured")), reached()));
    const running = runPhoneCallTest(START, live.deps);
    await measuring;
    const old = rig();
    old.deps.lockName = lockName;
    leftBehind(old);
    assert.equal(await runPhoneCallTest({ mode: "stop" }, old.deps), 1);
    assert.deepEqual(old.ops, []);
    assert.match(old.lines.join("\n"), /perhaps from another folder/);
    const second = rig();
    second.deps.lockName = lockName;
    assert.equal(await runPhoneCallTest(START, second.deps), 1);
    assert.deepEqual(second.ops, []);
    end();
    await running;
  });

  /** A run whose removal of the last port is sent and not answered until `answer` is called. */
  function hungRemoval(lockName: string) {
    const timer = globalThis.setTimeout;
    let expire = () => {};
    let answer: () => void = () => {};
    let sent: () => void = () => {};
    const hung = new Promise<void>((done) => (sent = done));
    globalThis.setTimeout = ((fn: () => void, ms?: number) => {
      if (ms === ADB_CLEANUP_TIMEOUT_MS) expire = fn;
      return timer(fn, ms);
    }) as typeof setTimeout;
    let first = true;
    const r = rig((what) => {
      if (!first || !what.startsWith("-s FAKE_ONE reverse --remove")) return undefined;
      first = false;
      globalThis.setTimeout = timer;
      expire();
      sent();
      return new Promise<ExecResult>((done) => (answer = () => done(ok())));
    });
    r.deps.lockName = lockName;
    return { r, hung, answer: () => answer() };
  }

  it("1342: keeps the computer until a command that was sent has come back, also over Ctrl-C", async () => {
    const lockName = computer();
    const { r, hung, answer } = hungRemoval(lockName);
    let ended = false;
    const running = runPhoneCallTest(START, r.deps).then((code) => ((ended = true), code));
    await hung;
    await new Promise((done) => setTimeout(done, 50));
    r.interrupt();
    r.interrupt();
    await new Promise((done) => setTimeout(done, 50));
    const next = rig();
    next.deps.lockName = lockName;
    assert.equal(await runPhoneCallTest(START, next.deps), 1);
    assert.deepEqual(next.ops, []);
    assert.equal(ended, false);
    assert.match(r.lines.join("\n"), /Waiting for a command to phone 1, at most 65 s/);
    assert.equal(r.lines.filter((line) => line.startsWith("Still waiting for a command to a phone")).length, 2);
    answer();
    assert.equal(await running, 1);
    assert.doesNotMatch(r.lines.join("\n"), /perhaps still coming/);
  });

  it("1342: a command that never comes back is named when the wait ends", async () => {
    const { r } = hungRemoval(computer());
    r.deps.adbWaitMs = 20;
    assert.equal(await runPhoneCallTest(START, r.deps), 1);
    assert.match(r.lines.join("\n"), /to phone 1 has not come back and is perhaps still coming: adb reverse --remove tcp:17881\./);
  });
});

describe("the warning about a token (F-T-039-1346)", () => {
  it("is shown also when stopping Docker fails, by the run and by --stop", async () => {
    const stderr = "WARNING: saved log contains 2 line(s) matching a token — do not share this file: x\nERROR: docker stop did not finish; container 0123456789ab may still run.";
    const r = rig();
    r.deps.execLiveKit = async (cmd) => (cmd === "stop" ? { ...bad(), stderr } : ok());
    const warned = () => r.lines.splice(0).filter((line) => line.includes("holds 2 line(s) with a token")).length;
    assert.equal(await runPhoneCallTest(START, r.deps), 1);
    assert.equal(warned(), 1);
    // Metro has ended with the run.
    r.deps.readProcessStartTime = () => null;
    assert.equal(await runPhoneCallTest({ mode: "stop" }, r.deps), 1);
    assert.equal(warned(), 1);
  });
});

describe("what a person sees", () => {
  const where = (lines: string[], text: RegExp) => lines.findIndex((line) => text.test(line));

  it("says that LiveKit is starting, when to tap Start, and at the end that everything is stopped", async () => {
    const r = rig((what) => {
      if (what === "livekit") assert.match(r.lines.at(-1)!, /^Starting LiveKit/);
      if (what === "measure") r.interrupt();
    });
    assert.equal(await runPhoneCallTest(START, r.deps), 2);
    const ready = where(r.lines, /^Ready\. Now tap Start on both phones\.$/);
    assert.ok(ready >= 0 && ready < where(r.lines, /^Step 7: .*not measured yet/), r.lines.join("\n"));
    assert.equal(r.lines.at(-1), "Everything this run started is stopped.");
  });

  it("ends with what is left when something could not be stopped, for the run and for --stop", async () => {
    let cleaning = false;
    const r = rig((what) => {
      if (what === "measure") cleaning = true;
      return cleaning && what.includes("force-stop") ? bad() : undefined;
    });
    assert.equal(await runPhoneCallTest(START, r.deps), 1);
    assert.match(r.lines.at(-1)!, /^Not everything is stopped/);
    r.deps.readProcessStartTime = () => null;
    assert.equal(await runPhoneCallTest({ mode: "stop" }, r.deps), 1);
    assert.match(r.lines.at(-1)!, /^Not everything is stopped/);
    cleaning = false;
    assert.equal(await runPhoneCallTest({ mode: "stop" }, r.deps), 0);
    assert.equal(r.lines.at(-1), "Everything of that run is stopped.");
  });

  it("--stop ends with the app to close by hand on a phone that is not connected", async () => {
    const r = rig((what) => (what === "devices" ? ok("") : undefined));
    leftBehind(r);
    assert.equal(await runPhoneCallTest({ mode: "stop" }, r.deps), 0);
    assert.match(r.lines.at(-1)!, /close the app by hand on the phone that is not connected/);
  });

  it("1323: Ctrl-C during an install says that it waits for it, and how long at most", async () => {
    const r = rig((what) => {
      // As a real Ctrl-C: it arrives while the command is out, not inside the call that sends it.
      if (what.includes(" install ")) {
        return new Promise<ExecResult>((done) => setImmediate(() => (r.interrupt(), r.interrupt(), done(ok()))));
      }
      return what.includes("pm list") ? ok() : undefined;
    });
    await runPhoneCallTest(START, r.deps);
    const said = r.lines.filter((line) => /install on phone 1 cannot be broken off; waiting for it, at most 5 minutes/.test(line));
    assert.equal(said.length, 2, r.lines.join("\n"));
  });

  it("1347: a lock that cannot be taken for another cause than a second run says the cause", async () => {
    for (const mode of [START, { mode: "stop" }] as const) {
      const r = rig();
      // Longer than a socket name may be.
      r.deps.lockName = "x".repeat(200);
      assert.equal(await runPhoneCallTest(mode, r.deps), 1);
      assert.match(r.lines.join("\n"), /lock .* could not be taken \(E[A-Z]+\)/);
      assert.doesNotMatch(r.lines.join("\n"), /another/);
      assert.deepEqual(r.ops, []);
    }
  });

  it("1348: before the advice to uninstall, says that the app's data is lost and to look first", async () => {
    const adb = async (_adb: string, args: string[]) => ok(args.includes("list") ? INSTALLED : "", args.includes("start") ? "Error: no" : "");
    const said = (await prepareAppOnPhone("adb", { index: 1, serial: "FAKE_ONE", androidVersion: "14", apiLevel: "34", abi: "x" }, "a.apk", adb))!;
    assert.ok(said.indexOf("deletes its data") > 0 && said.indexOf("deletes its data") < said.indexOf("uninstall it there"), said);
    assert.match(said, /Look at the app on that phone first/);
  });

  it("1324: on Android 10 and older the list is asked without --user", async () => {
    for (const [apiLevel, user] of [["29", false], ["30", true]] as const) {
      const sent: string[] = [];
      const adb = async (_adb: string, args: string[]) => (sent.push(args.join(" ")), ok(INSTALLED));
      await prepareAppOnPhone("adb", { index: 1, serial: "FAKE_ONE", androidVersion: "x", apiLevel, abi: "x" }, "a.apk", adb);
      assert.equal(sent[0]!.includes("--user current"), user, apiLevel);
    }
  });

  it("9: Metro does not announce itself, and its last lines are kept also after a good start", async () => {
    const free = createServer().listen(0, "127.0.0.1");
    await once(free, "listening");
    const { port } = free.address() as AddressInfo;
    await new Promise((done) => free.close(done));
    const metro = join(scratch, "metro-bin");
    writeFileSync(metro, `#!${process.execPath}
console.log("announce " + process.env.EXPO_UNSTABLE_BONJOUR + " harness " + process.env.EXPO_PUBLIC_CALL_HARNESS);
require("node:net").createServer().listen(${port}, "127.0.0.1", () => console.error("ERROR  red screen of serialABC"));
`);
    chmodSync(metro, 0o700);
    const logPath = join(scratch, "metro.log");
    const handle = await startMetroProcess(port, { metroBin: metro, logPath, secrets: ["serialABC"] });
    await delay(100);
    await handle.stop();
    const log = readFileSync(logPath, "utf8");
    assert.match(log, /^announce 0 harness 1$/m);
    assert.match(log, /^ERROR {2}red screen of \[redacted\]$/m);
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
      // The answer comes only after the run has given up waiting for it.
      r.deps.adbWaitMs = 10;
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
    // A shorter limit is the caller's own wish: the same words without one have the general limit.
    const slow = createDefaultDeps({ notePath: "unused", expectedApkSha256: "hash", adbCallTimeoutMs: 20_000 });
    assert.equal((await slow.execAdb(fake, ["-s", "FAKE_ONE", "reverse", "--list"], 100)).timedOut, true);
    assert.equal((await slow.execAdb(fake, ["-s", "FAKE_ONE", "reverse", "--list"])).ok, true);
    // The command's list of adb calls that are still out hands the limit on.
    const asked: Array<number | undefined> = [];
    await trackAdb(async (_adb, _args, limitMs) => (asked.push(limitMs), ok())).exec("adb", [], 7);
    assert.deepEqual(asked, [7]);
  });
});
