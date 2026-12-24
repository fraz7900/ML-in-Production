import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { recordCall, type RecordDeps } from "./phone-recorder.js";

const EPOCH = 1_766_500_000_000;
const SERIALS = ["SERIAL-ONE", "SERIAL-TWO"];
const UID = 10_234;

/** Time that only moves when the test moves it. */
function virtualTime() {
  let now = 0;
  let waiting: Array<{ at: number; go: () => void }> = [];
  const sleep = (ms: number, signal?: AbortSignal) => new Promise<void>((done) => {
    if (signal?.aborted) return done();
    const entry = { at: now + ms, go: () => { signal?.removeEventListener("abort", cut); done(); } };
    const cut = () => { waiting = waiting.filter((other) => other !== entry); done(); };
    signal?.addEventListener("abort", cut, { once: true });
    waiting.push(entry);
  });
  const advance = async (to: number) => {
    for (;;) {
      await new Promise((done) => setImmediate(done));
      const next = waiting.toSorted((a, b) => a.at - b.at)[0];
      if (!next || next.at > to) break;
      waiting = waiting.filter((other) => other !== next);
      now = next.at;
      next.go();
    }
    now = to;
  };
  return { now: () => now, sleep, advance };
}

/** A line the app writes at `at` ms. */
interface Written { at: number; msg: string; uid?: number }
interface Phone { ahead: number; log: Written[]; out: Array<[number, number]>; speaker: boolean; api: string; dumpTakes: (at: number) => number }

const ready = (at: number, n: number): Written => ({ at, msg: `YHARNESS1 ${JSON.stringify({ v: 1, n, t: at + 400, k: "phase", p: "ready", c: null, why: null })}` });
const usual = () => [ready(1_000, 1), ready(30_000, 2), ready(60_000, 3)];

const dumpText = (speaker: boolean) => [
  "- Actual mode = MODE_IN_COMMUNICATION", "Devices of Alice Example, +49 151 2345678",
  `  Active communication device: AudioDeviceAttributes: role:output type:${speaker ? "speaker" : "earpiece"} addr:`,
  "RecordActivityMonitor dump time: 1:00:00", "riid 7; active? true",
  "  session:9 -- source client=VOICE, dev=x -- uid:1 -- patch:2 -- pack:com.anonymous.yaarian -- f -- silenced:false -- e", "", "",
].join("\n");

/** A stand-in for adb, the database, the disk and the clock. */
function rig(over: Partial<Phone>[] = [{}, {}]) {
  const v = virtualTime();
  const phones: Phone[] = over.map((o) => ({ ahead: 0, log: [], out: [], speaker: false, api: "34", dumpTakes: () => 300, ...o }));
  const run = {
    dateTakes: (() => 40) as (phone: number, at: number) => number,
    calls: [] as Array<{ at: number; words: string; phone: number; limitMs: number | undefined }>, writes: [] as string[], said: [] as string[], follows: 0, open: 0,
    since: [] as string[], mappingsGone: new Set<number>(), busy: new Set<number>(), uid: true,
    disk: (() => null) as (at: number) => string | null,
    onCall: (() => {}) as (words: string) => void,
    argv: [] as string[][], deaf: new Set<number>(), portsTake: 0, closes: true, broken: false,
  };
  const gone = (i: number) => phones[i]!.out.some(([from, to]) => v.now() >= from && v.now() < to);
  const ok = (stdout: string) => ({ ok: true, stdout, stderr: "", code: 0 });
  const no = { ok: false, stdout: "", stderr: "adb: device 'SERIAL' not found", code: 1 };
  const execAdb = async (_adb: string, args: string[], limitMs?: number) => {
    const i = SERIALS.indexOf(args[1]!);
    const phone = phones[i]!;
    const words = args.slice(2).join(" ");
    run.calls.push({ at: v.now(), words, phone: i, limitMs });
    run.onCall(words);
    run.open += 1;
    try {
      if (gone(i)) return (await v.sleep(20), no);
      if (words === "shell date +%s.%N") {
        const takes = run.dateTakes(i, v.now());
        if (takes > (limitMs ?? Infinity)) return (await v.sleep(limitMs!), { ...no, stderr: "", timedOut: true });
        await v.sleep(takes / 2);
        const stamp = ((EPOCH + v.now() + phone.ahead) / 1000).toFixed(9);
        await v.sleep(takes / 2);
        return ok(`${stamp}\n`);
      }
      if (words === "get-state") return ok("device\n");
      if (words.startsWith("shell pm list packages -U")) {
        run.argv.push(args);
        return ok(run.uid ? `package:com.anonymous.yaarian uid:${UID}\n` : "");
      }
      if (words === "reverse --list") {
        if (run.portsTake) await v.sleep(run.portsTake);
        return ok(run.mappingsGone.has(i) ? "" : [[3000, 4000], [8081, 8081], [17880, 17880], [17881, 17881]].map(([a, b]) => `usb tcp:${a} tcp:${b}`).join("\n"));
      }
      assert.equal(words, "shell dumpsys audio");
      assert.equal(run.busy.has(i), false, "a second dump of a phone while one is out");
      run.busy.add(i);
      const takes = phone.dumpTakes(v.now());
      await v.sleep(Math.min(takes, 5_000));
      run.busy.delete(i);
      return takes >= 5_000 ? { ...no, stderr: "", timedOut: true } : ok(dumpText(phone.speaker));
    } finally {
      run.open -= 1;
    }
  };
  const calls = () => (v.now() < 20_000 ? [] : [{ state: v.now() < 60_000 ? "accepted" : "ended", created_at: new Date(EPOCH + 20_000), accepted_at: new Date(EPOCH + 22_000) }]);
  const deps: RecordDeps = {
    now: v.now,
    wallMs: () => EPOCH + v.now(),
    sleep: v.sleep,
    commit: () => "abc1234",
    dir: "/records",
    write: (_path, text) => {
      const code = run.disk(v.now());
      if (code) throw Object.assign(new Error(`${code} /home/somebody`), { code });
      run.writes.push(text);
    },
    follow: (_adb, args, onLine) => {
      const i = SERIALS.indexOf(args[1]!);
      const phone = phones[i]!;
      const since = args[args.indexOf("-T") + 1]!;
      run.argv.push(args);
      run.since.push(`${i} ${since}`);
      if (run.broken) throw new Error("no such program");
      // A reader that ends at once, every time.
      if (run.deaf.has(i)) return { done: Promise.resolve(), stop: () => {} };
      run.follows += 1;
      const stop = new AbortController();
      const sent = new Set<Written>();
      const done = (async () => {
        onLine("--------- beginning of main");
        while (!stop.signal.aborted && !gone(i)) {
          for (const line of phone.log) {
            const stamp = EPOCH + line.at + phone.ahead;
            if (sent.has(line) || line.at > v.now() || stamp < Number(since) * 1000) continue;
            sent.add(line);
            onLine(`      ${(stamp / 1000).toFixed(6)} ${line.uid ?? UID}  1234  1250 I ReactNativeJS: ${line.msg}`);
          }
          await v.sleep(100, stop.signal);
        }
        run.follows -= 1;
      })();
      return { done, stop: () => stop.abort() };
    },
    openDatabase: async (database) => {
      assert.equal(database, "yaarian_e2e_1");
      return {
        query: async () => {
          await v.sleep(5);
          const rows = calls();
          // As the database answers a LEFT JOIN: without a call, one row with no state.
          return (rows.length ? rows : [{ state: null }]).map((row) => ({ blocks: v.now() < 90_000 ? 0 : 1, ...row }));
        },
        end: () => (run.closes ? Promise.resolve() : new Promise<void>(() => {})),
      };
    },
  };
  const stop = new AbortController();
  const context = {
    proof: "b" as const, adb: "adb", execAdb, backendBase: new URL("http://127.0.0.1:4000"), signal: stop.signal,
    database: "yaarian_e2e_1" as string | undefined,
    launched: new Map(SERIALS.map((serial) => [serial, -500])),
    phones: phones.map((phone, i) => ({ index: (i + 1) as 1 | 2, serial: SERIALS[i]!, androidVersion: phone.api === "34" ? "14" : "11", apiLevel: phone.api, abi: "arm64-v8a" })),
    say: (line: string) => void run.said.push(line),
  };
  /** Records until `ms`, then presses Ctrl-C. */
  const record = async (ms = 100_000) => {
    let back = false;
    const done = recordCall(context, deps).then(() => { back = true; });
    await v.advance(ms);
    stop.abort();
    await v.advance(ms + 20_000);
    assert.equal(back, true, "the recording did not return after Ctrl-C");
    await done;
    return JSON.parse(run.writes.at(-1) ?? "null");
  };
  return { v, phones, run, deps, context, stop, record };
}

interface Entry { from: number; to: number; failed?: string; times?: number; recording?: string; mode?: string; speakerOff?: string }

describe("the recording of a measured call", () => {
  it("records a good run: each phone's own lines, dumps and clock, and the server's state", async () => {
    const before: Written = { at: -2_000, msg: ready(-300, 7).msg };
    const r = rig([{ log: [before, ...usual()] }, { log: usual(), speaker: true, ahead: 3_000 }]);
    const record = await r.record();
    assert.deepEqual([record.end, record.commit, record.proof], ["ended by hand", "abc1234", "b"]);
    assert.equal(JSON.parse(r.run.writes[0]!).end, "not finished");
    for (const [i, phone] of record.phones.entries()) {
      // The line of an earlier start of the app is not read.
      assert.deepEqual(phone.lines.map((l: { line: { n: number } }) => l.line.n), [1, 2, 3]);
      for (const [j, at] of [1, 30, 60].entries()) {
        const span = phone.lines[j].at;
        assert.ok(span.from <= at && at <= span.to && span.to - span.from <= 0.2, `${at} in ${span.from}..${span.to}`);
      }
      assert.ok(Math.abs(phone.clock.samples[0].phoneAhead.from - (i ? 3 : 0)) < 0.1);
      assert.ok(phone.clock.samples.length >= 9);
      // Phone 2's dumps say speaker. A swap of the phones' dumps cannot be seen in the data, so it is pinned here.
      const dumps = phone.dumps as Entry[];
      assert.ok(dumps.every((d) => d.speakerOff === (i ? "no" : "yes") && d.recording === "yes" && d.mode === "communication"));
      assert.ok(dumps.length > 150 && dumps.every((d, j) => j === 0 || d.from - dumps[j - 1]!.to <= 0.5));
    }
    const { changes, lastRead, asked } = record.server;
    assert.equal(asked, "yes");
    assert.deepEqual(changes.map((c: { calls: Array<{ state: string }>; blockStands: boolean }) => [c.calls[0]?.state, c.blockStands]),
      [[undefined, false], ["accepted", false], ["ended", false], ["ended", true]]);
    assert.ok(changes[2].at.from <= 60 && 60 <= changes[2].at.to && changes[2].at.to - changes[2].at.from < 2.5);
    assert.ok(lastRead.to > 97);
  });

  it("notes a cable that is out, reads on from the last line, and says that the mappings are gone", async () => {
    const r = rig([{ log: [...usual(), ready(55_000, 4)], out: [[40_000, 60_000]] }, {}]);
    r.run.onCall = () => { if (r.v.now() > 40_000) r.run.mappingsGone.add(0); };
    const [one, two] = (await r.record()).phones;
    const failed = (one.dumps as Entry[]).filter((dump) => dump.failed);
    assert.equal(failed.length, 1);
    assert.ok(failed[0]!.from < 41 && failed[0]!.to > 58 && failed[0]!.times! > 5);
    assert.deepEqual(one.lines.map((l: { line: { n: number } }) => l.line.n), [1, 2, 3, 4]);
    const last = ((EPOCH + 30_000) / 1000).toFixed(3);
    const again = r.run.since.filter((since) => since.startsWith("0 ")).slice(1);
    assert.ok(again.length > 0 && again.every((since) => since === `0 ${last}`));
    assert.deepEqual([one.portsLost.length, two.portsLost.length], [1, 0]);
    const lost = r.run.said.filter((line) => /port mappings.*start again/.test(line));
    assert.equal(lost.length, 1);
    assert.match(lost[0]!, /^Phone 1/);
    // The person is told that the cable is out, and that the phone is back.
    assert.equal(r.run.said.filter((line) => /^Phone 1 (does not answer|answers again)/.test(line)).length, 2);
    // When we were really looking: not while the cable was out, and why each stretch ended.
    const readers = one.log.readers as Array<{ from: number; to: number; lines: number; end: string }>;
    assert.deepEqual(readers.map((reader) => [reader.end, reader.lines > 0]), [["cable", true], ["ended by us", true]]);
    assert.ok(readers[0]!.to >= 40 && readers[0]!.to < 41 && readers[1]!.from >= 60 && readers[1]!.to >= 99);
    assert.equal(two.log.readers.length, 1);
    assert.deepEqual(r.run.said.filter((line) => /reading of its log|log is read again/.test(line)).map((line) => line.slice(0, 40)),
      ["Phone 1: the reading of its log ended (i", "Phone 1: its log is read again."]);
  });

  it("tells the person at once when a reader keeps ending, or no line comes, and does not call that log read", async () => {
    const r = rig([{ log: usual() }, { log: usual() }]);
    r.run.deaf.add(0);
    const [one, two] = (await r.record(30_000)).phones;
    const readers = one.log.readers as Array<{ lines: number; end: string }>;
    assert.ok(readers.length > 5 && readers.every((reader) => reader.lines === 0 && reader.end === "ended by itself"));
    assert.equal(r.run.said.filter((line) => /^Phone 1: the reading of its log ended \(by itself\)/.test(line)).length, 1);
    assert.equal(r.run.said.filter((line) => /^Phone 1: no line of the app has come/.test(line)).length, 1);
    assert.deepEqual(r.run.said.filter((line) => /^Phone 2/.test(line)), []);
    assert.deepEqual(two.log.readers.map((reader: { end: string }) => reader.end), ["ended by us"]);
  });

  it("gives the last lines a time, by one more answer of the clock after they were read", async () => {
    const r = rig([{ log: [...usual(), ready(99_500, 4)] }, {}]);
    const [one] = (await r.record()).phones;
    assert.ok(one.lines[3].at && one.lines[3].at.from <= 99.5 && 99.5 <= one.lines[3].at.to);
    assert.ok(one.clock.samples.at(-1).at >= 100);
  });

  it("gives the last look at the clocks 5 s in all, says when it is slow, and ends it at a failed try", async () => {
    const r = rig([{ log: usual() }, { out: [[25_000, 90_000]] }]);
    r.run.dateTakes = (phone, at) => (phone === 0 && at >= 30_000 ? 4_900 : 40);
    const record = await r.record(30_000);
    // Ctrl-C at 30 s, the dump that was out, then 5 s.
    assert.ok(record.lasted.seconds > 34 && record.lasted.seconds <= 35.5, `${record.lasted.seconds}`);
    assert.ok(record.phones[0].clock.samples.at(-1).at >= 30, "the one answer that came is kept");
    assert.equal(r.run.said.filter((line) => /Still asking/.test(line)).length, 1);
    assert.equal(r.run.calls.filter((call) => call.phone === 1 && call.words.includes("date") && call.at >= 30_000).length, 1);
    const quick = rig();
    await quick.record(30_000);
    assert.deepEqual(quick.run.said.filter((line) => /Still asking/.test(line)), []);
  });

  it("says why no log reader could start, and counts no head of a log as a line", async () => {
    const noUser = rig();
    noUser.run.uid = false;
    await noUser.record(30_000);
    const noClock = rig();
    noClock.run.dateTakes = () => 600_000;
    await noClock.record(30_000);
    for (const [r, why] of [[noUser, /user id on the phone is not known/], [noClock, /clock could not be read/]] as const) {
      const said = r.run.said.filter((line) => /^Phone 1:/.test(line));
      assert.equal(said.length, 1);
      assert.match(said[0]!, why);
      assert.doesNotMatch(said[0]!, /Tap Start/);
    }
    // The 20 s count from the launch of the app, not from the start of the record.
    const silent = rig();
    silent.context.launched = new Map(SERIALS.map((serial) => [serial, -8_000]));
    const [one] = (await silent.record(13_000)).phones;
    assert.match(silent.run.said.join("\n"), /Phone 1: no line of the app has come/);
    assert.equal(one.log.readers[0].lines, 0);
  });

  it("waits neither for a look at the ports that hangs nor for a database that does not close", async () => {
    const r = rig([{ log: usual() }, {}]);
    r.run.portsTake = 600_000;
    r.run.closes = false;
    const record = await r.record(45_000);
    assert.equal(record.end, "ended by hand");
    assert.ok(record.phones[0].clock.samples.length >= 5, "the clock was still asked");
  });

  it("asks exactly this of logcat and of pm, and records a fault as a fault", async () => {
    const r = rig();
    await r.record(5_000);
    const of = (word: string) => r.run.argv.find((args) => args[1] === "SERIAL-ONE" && args.includes(word));
    assert.deepEqual(of("logcat"), ["-s", "SERIAL-ONE", "logcat", "-v", "threadtime", "-v", "epoch", "-v", "usec", "-v", "uid",
      // From the app's launch on the phone's clock, at the early end of what the clock answer allows.
      "-T", ((EPOCH - 520) / 1000).toFixed(3), "ReactNativeJS:V", "*:S"]);
    assert.deepEqual(of("pm"), ["-s", "SERIAL-ONE", "shell", "pm", "list", "packages", "-U", "--user", "current", "com.anonymous.yaarian"]);
    // Every look of the recording brings its own short limit.
    assert.ok(r.run.calls.every((call) => (call.at < 5_000 ? call.limitMs === 5_000 : call.limitMs! <= 5_000)));
    const broken = rig();
    broken.run.broken = true;
    assert.equal((await broken.record(5_000)).end, "stopped by a fault");
    assert.match(broken.run.said.join("\n"), /because of a fault/);
  });

  it("ends a dump that hangs and only then begins the next one", async () => {
    const r = rig([{ dumpTakes: (at) => (at > 10_000 && at < 11_000 ? 60_000 : 300) }, {}]);
    const [one] = (await r.record()).phones;
    const hung = (one.dumps as Entry[]).filter((dump) => dump.failed === "no answer in time");
    assert.equal(hung.length, 1);
    assert.ok(Math.abs(hung[0]!.to - hung[0]!.from - 5) < 0.01);
  });

  it("leaves no foreign line, name, number or serial anywhere", async () => {
    const log: Written[] = [
      { at: 10, msg: "Alice Example called +49 151 2345678" },
      { at: 20, msg: ready(20, 9).msg, uid: 10_999 },
      { at: 30, msg: 'YHARNESS1 {"v":1,"n":2,"t":1,"k":"phase","p":"ready","c":null,"why":null,"who":"Alice Example"}' },
    ];
    const r = rig([{ log }, {}]);
    const record = await r.record();
    assert.doesNotMatch([...r.run.writes, ...r.run.said].join("\n"), /Alice|151|2345678|SERIAL|\/home|10999|10234/);
    assert.equal(record.phones[0].log.invalidLines, 1);
  });

  it("begins nothing after Ctrl-C but the last look at the clocks, and ends everything it began", async () => {
    const places = ["pm list", "date", "dumpsys", "reverse --list"].map((place) => [place, 30_000] as const);
    for (const [place, ms] of [...places, ["", 0] as const, ["", 1] as const, ["", 130] as const, ["", 12_003] as const]) {
      const r = rig([{ log: usual() }, {}]);
      let after = -1;
      r.run.onCall = (words) => { if (place && words.includes(place) && after < 0) { r.stop.abort(); after = r.run.calls.length; } };
      const record = await r.record(ms);
      const late = place ? r.run.calls.slice(after) : r.run.calls.filter((call) => call.at > ms);
      assert.ok(late.every((call) => call.words === "shell date +%s.%N") && late.length <= 6, `${place}${ms}: a command after Ctrl-C`);
      assert.deepEqual([r.run.open, r.run.follows, record.end], [0, 0, "ended by hand"], `${place}${ms}`);
    }
  });

  it("goes on when the record cannot be written, says so once, and says when the last write failed", async () => {
    const r = rig();
    r.run.disk = (at) => (at > 10_000 && at < 30_000 ? "ENOSPC" : null);
    assert.equal((await r.record()).end, "ended by hand");
    assert.equal(r.run.said.filter((line) => /cannot be written \(ENOSPC\)/.test(line)).length, 1);
    assert.equal(r.run.said.filter((line) => /written again/.test(line)).length, 1);
    const full = rig();
    full.run.disk = (at) => (at > 10_000 ? "ENOSPC" : null);
    assert.equal((await full.record()).end, "not finished");
    assert.match(full.run.said.join("\n"), /NOT complete.*ENOSPC/);
    assert.doesNotMatch(full.run.said.join("\n"), /somebody/);
  });

  it("says at the start what a phone does not tell, and records what it cannot ask as not seen", async () => {
    const r = rig([{ api: "30", log: usual() }, {}]);
    r.run.uid = false;
    r.context.database = undefined;
    const record = await r.record(30_000);
    assert.match(r.run.said[0]!, /^Phone 1: .*cannot be judged for the earpiece/);
    assert.equal(r.run.said.filter((line) => /earpiece/.test(line)).length, 1);
    assert.deepEqual([record.phones[0].log.notRead, record.phones[0].log.readers], ["the app's user id on the phone is not known", []]);
    assert.equal(record.phones[0].lines.length, 0);
    assert.deepEqual([record.server.asked, record.server.reason], ["not asked", "the run's database is not known"]);
    const down = rig();
    down.deps.openDatabase = async () => { throw new Error("password of somebody"); };
    const none = await down.record(30_000);
    assert.deepEqual([none.server.asked, none.server.reason], ["not asked", "the run's database could not be read"]);
    assert.doesNotMatch(down.run.writes.join(""), /somebody/);
  });

  /** What a record says of a run in which a clock was set: no line, dump or server fact has a time. */
  const countsNot = (r: ReturnType<typeof rig>, record: Awaited<ReturnType<ReturnType<typeof rig>["record"]>>, whose: string, within: [number, number]) => {
    const reason = whose === "The computer's" ? "This computer slept, or its clock was changed" : `${whose} clock was changed, or this computer slept`;
    assert.equal(record.disturbed?.reason, reason);
    const { from, to } = record.disturbed.between;
    assert.ok(from <= within[1] && to >= within[0] && from < to, `between ${from} and ${to}`);
    for (const phone of record.phones) {
      assert.equal(phone.widestLine, null);
      assert.ok(phone.lines.every((l: Record<string, unknown>) => l.at === null && !("stamp" in l) && !("arrived" in l)));
      assert.ok(phone.dumps.every((d: object) => !("from" in d) && !("to" in d)));
    }
    assert.ok(!("lastRead" in record.server));
    assert.ok(record.server.changes.every((c: { calls: object[] }) =>
      !("at" in c) && c.calls.every((call) => !("createdWall" in call) && !("acceptedWall" in call))));
    assert.equal(r.run.said.filter((line) => line === `${reason}. This attempt does not count. Press Ctrl-C and start again.`).length, 1);
    assert.equal(r.run.said.at(-1), `This attempt does not count: ${reason}. Start again.`);
  };

  it("does not count a run in which a phone's clock was set, back or forward, also just before Ctrl-C (F-T-039-1601)", async () => {
    // The clock is set at `at` ms; the last case only after Ctrl-C, so that the last look alone sees it.
    for (const [by, at, within] of [[-3_000, 19_000, [19, 21]], [3_000, 19_000, [19, 21]], [-3_000, 40_000, [31, 41]],
      // A set of 0.2 s is far above what a clock drifts between two answers (F-T-039-1844).
      [-200, 19_000, [19, 21]], [200, 19_000, [19, 21]]] as const) {
      const r = rig([{ log: usual() }, { log: usual() }]);
      r.run.onCall = () => { if (r.v.now() >= at) r.phones[1]!.ahead = by; };
      countsNot(r, await r.record(40_000), "Phone 2's", [...within]);
    }
  });

  it("does not count a run in which the computer slept or its clock was set (F-T-039-1602)", async () => {
    // Asleep for 30 s: the wall clock goes on, the steady one does not, and the phone's clock looks set.
    const asleep = rig([{ log: usual() }, {}]);
    asleep.deps.wallMs = () => EPOCH + asleep.v.now() + (asleep.v.now() >= 12_100 ? 30_000 : 0);
    asleep.run.onCall = () => { if (asleep.v.now() >= 12_100) asleep.phones[0]!.ahead = 30_000; };
    countsNot(asleep, await asleep.record(31_000), "The computer's", [11, 13]);
    // Set for less than a second's time, between two writes and two clock answers: only the steady look sees it.
    const brief = rig();
    brief.deps.wallMs = () => EPOCH + brief.v.now() - (brief.v.now() >= 12_200 && brief.v.now() < 13_400 ? 1_500 : 0);
    countsNot(brief, await brief.record(31_000), "The computer's", [12, 13]);
    // Set before the phones are ready: nothing more is said of the call.
    const early = rig([{ log: usual() }, { log: usual() }]);
    early.deps.wallMs = () => EPOCH + early.v.now() + (early.v.now() >= 300 ? 30_000 : 0);
    await early.record(31_000);
    assert.deepEqual(early.run.said.filter((line) => /phones are ready/.test(line)), []);
    // Set after Ctrl-C, with no phone left to answer: the look before the write sees it (F-T-039-1844).
    const late = rig([{ log: usual(), out: [[20_000, 1e9]] }, { log: usual(), out: [[20_000, 1e9]] }]);
    late.deps.wallMs = () => EPOCH + late.v.now() + (late.stop.signal.aborted ? 5_000 : 0);
    countsNot(late, await late.record(31_000), "The computer's", [30, 36]);
    // A wall clock that is slowly put right is not one that was set, also with more than 1 s in all.
    const slewed = rig();
    slewed.deps.wallMs = () => EPOCH + slewed.v.now() * 1.05;
    assert.equal((await slewed.record(31_000)).disturbed, undefined);
    assert.deepEqual(slewed.run.said.filter((line) => /does not count/.test(line)), []);
  });

  it("counts only a new line of the app, and only such a line says that the log is back (F-T-039-1604)", async () => {
    const r = rig([{ log: [ready(1_500, 1), { at: 5_000, msg: "ordinary text", uid: 10_999 }], out: [[3_000, 4_000]] }]);
    const [one] = (await r.record(8_000)).phones;
    assert.deepEqual(one.log.readers.map((reader: { lines: number }) => reader.lines), [1, 0]);
    assert.deepEqual(r.run.said.filter((line) => /log is read again/.test(line)), []);
  });

  it("asks the database one statement, so that nothing is asked after Ctrl-C and calls and block are of one moment", async () => {
    const stopped = rig([{}]);
    const late: string[] = [];
    stopped.deps.openDatabase = async () => ({
      query: async (sql) => {
        // LEFT: without it a block that stands before the first call would be recorded as none (F-T-039-1844).
        assert.match(sql, /\) b LEFT JOIN calls c ON true /);
        if (stopped.stop.signal.aborted) late.push(sql);
        await stopped.v.sleep(100);
        return [{ blocks: 0, n: 0, state: null }];
      },
      end: async () => {},
    });
    assert.deepEqual((await stopped.record(50)).server.changes.map((c: { calls: unknown[] }) => c.calls), [[]]);
    assert.deepEqual(late, []);
    // A block, which ends the call, is committed while the database is being asked (F-T-039-1606).
    const r = rig([{}]);
    r.deps.openDatabase = async () => ({
      query: async (sql) => {
        const blocked = r.v.now() >= 2_050;
        await r.v.sleep(20);
        const call = { state: blocked ? "ended" : "accepted" };
        if (sql.includes("JOIN")) return [{ blocks: Number(blocked), ...call }];
        return sql.includes("blocks") ? [{ n: Number(blocked) }] : [call];
      },
      end: async () => {},
    });
    const { changes } = (await r.record(6_000)).server;
    assert.deepEqual(changes.map((c: { calls: Array<{ state: string }>; blockStands: boolean }) => [c.calls[0]!.state, c.blockStands]),
      [["accepted", false], ["ended", true]]);
  });

  it("reads a log only of a phone that says it is there (F-T-039-1607)", async () => {
    const r = rig([{}]);
    const exec = r.context.execAdb;
    r.context.execAdb = async (adb, args, limitMs) =>
      (args.includes("get-state") ? { ok: true, code: 0, stdout: "offline\n", stderr: "" } : exec(adb, args, limitMs));
    assert.deepEqual((await r.record(10_000)).phones[0].log.readers, []);
  });

  it("reads again from no later than the last line (F-T-039-1611)", async () => {
    const r = rig([{ log: [{ ...ready(1_999, 1), at: 1_999.65 }, { ...ready(1_999, 2), at: 1_999.85 }] }]);
    const follow = r.deps.follow;
    let first = true;
    r.deps.follow = (adb, args, onLine) => {
      if (!first) return follow(adb, args, onLine);
      first = false;
      const line = `${((EPOCH + 1_999.65) / 1000).toFixed(6)} ${UID} 123 456 I ReactNativeJS: ${ready(1_999, 1).msg}`;
      return { done: r.v.sleep(1_100).then(() => onLine(line)), stop: () => {} };
    };
    const [one] = (await r.record(6_000)).phones;
    assert.deepEqual(one.lines.map((l: { line: { n: number } }) => l.line.n), [1, 2]);
  });
});
