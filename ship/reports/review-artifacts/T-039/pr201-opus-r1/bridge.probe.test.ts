/**
 * @jest-environment node
 *
 * Opus round-1 probes for PR #201 (head 4e493272), audio bridge. Copy to `apps/mobile/__tests__/` and run with jest.
 * Tests named "F-T-039-44x" state the behaviour the reviewer asks for and are RED on that head. The others are GREEN.
 */
import { setImmediate as realImmediate } from "node:timers";

import { createAndroidAudioBridge, type AndroidAudioSession } from "../src/calls/androidAudioBridge";
import { createAudioQueue } from "../src/calls/audioQueue";

/** A clock that jumps to the next timer, or skips time without firing timers (a stalled or paused JS thread). */
class JumpClock {
  t = 0;
  private seq = 0;
  private timers: { id: number; at: number; run: () => void }[] = [];
  now = (): number => this.t;
  setTimer = (run: () => void, ms: number): (() => void) => {
    const id = (this.seq += 1);
    this.timers.push({ id, at: this.t + ms, run });
    return () => {
      this.timers = this.timers.filter((x) => x.id !== id);
    };
  };
  step(): boolean {
    if (this.timers.length === 0) return false;
    this.timers.sort((a, b) => a.at - b.at || a.id - b.id);
    const next = this.timers.shift()!;
    this.t = Math.max(this.t, next.at);
    next.run();
    return true;
  }
  skip(ms: number): void {
    this.t += ms;
  }
}
/** One turn of the real event loop: every microtask has run, so no timer fires before the work that would cancel it. */
const flush = (): Promise<void> => new Promise<void>((resolve) => void realImmediate(resolve));
async function drain(clock: JumpClock, max = 20_000): Promise<void> {
  for (let i = 0; i < max; i += 1) {
    await flush();
    if (!clock.step()) return;
  }
  throw new Error("did not drain");
}
async function settle<T>(clock: JumpClock, p: Promise<T>): Promise<T> {
  let done = false;
  void p.finally(() => (done = true));
  for (let i = 0; i < 5000 && !done; i += 1) {
    await flush();
    if (!done) clock.step();
  }
  return p;
}
const owner = (n: number) => ({ sessionId: "S", callId: `C${n}`, gen: n });

/**
 * AudioSwitchManager.java:127-181 and LivekitReactNativeModule.kt:119-134 as a model: void calls and reads run in order
 * on one native thread, `start`/`stop` clear this handler's queue and post to the front of a main thread with random
 * delays, and devices arrive through a later main-thread callback. `clearsFirst`: the list is emptied some ms before
 * `audioSwitch` becomes null (not known, the library's bytecode was not read).
 */
class NativeModel implements AndroidAudioSession {
  sw: { active: boolean; devices: string[] } | null = null;
  main: { group: "asm" | "sys"; name: string; run: () => void }[] = [];
  starts = 0;
  skippedStarts = 0;
  private busy = false;
  private nativeAt = 0;
  constructor(private c: JumpClock, private rnd: () => number, private slow: number, private clearsFirst = false) {}
  private native<T>(fn: () => T): Promise<T> {
    this.nativeAt = Math.max(this.nativeAt, this.c.t) + this.rnd() * 3;
    return new Promise((resolve) => {
      this.c.setTimer(() => resolve(fn()), this.nativeAt - this.c.t);
    });
  }
  private pump(): void {
    if (this.busy || this.main.length === 0) return;
    this.busy = true;
    const delay = this.rnd() < 0.15 ? this.rnd() * this.slow : this.rnd() * 20;
    this.c.setTimer(() => {
      this.busy = false;
      this.main.shift()?.run();
      this.pump();
    }, delay);
  }
  private post(name: string, run: () => void): void {
    this.main = this.main.filter((j) => j.group !== "asm");
    this.main.unshift({ group: "asm", name, run });
    this.pump();
  }
  configureAudio = async (): Promise<void> => void this.native(() => undefined);
  startAudioSession = async (): Promise<void> => {
    void this.native(() => {
      if (this.sw !== null) {
        this.skippedStarts += 1;
        return;
      }
      this.post("start", () => {
        const sw = { active: true, devices: [] as string[] };
        this.sw = sw;
        this.starts += 1;
        this.main.push({ group: "sys", name: "devices", run: () => void (this.sw === sw && (sw.devices = ["earpiece", "speaker"])) });
        this.pump();
      });
    });
  };
  stopAudioSession = async (): Promise<void> => {
    void this.native(() =>
      this.post("stop", () => {
        if (this.sw !== null && this.clearsFirst) {
          const sw = this.sw;
          sw.devices = [];
          this.busy = true;
          this.c.setTimer(() => {
            this.busy = false;
            if (this.sw === sw) this.sw = null;
            this.pump();
          }, this.rnd() * 5);
          return;
        }
        this.sw = null;
      }),
    );
  };
  getAudioOutputs = (): Promise<string[]> => this.native(() => [...(this.sw?.devices ?? [])]);
  selectAudioOutput = async (): Promise<void> => undefined;
}

const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

describe.each([
  ["list empty only when stopped", false],
  ["list emptied a moment before stopped", true],
])("model of the native manager: %s", (_n, clearsFirst) => {
  test("no false acknowledgement and no old stop after a new start in 400 random orders", async () => {
    const count = { started: 0, failed: 0, stopped: 0, stopFailed: 0, runsBlocked: 0 };
    const bad: string[] = [];
    for (let seed = 1; seed <= 400; seed += 1) {
      const rnd = rng(seed);
      const c = new JumpClock();
      const native = new NativeModel(c, rnd, seed % 3 === 0 ? 5000 : 900, clearsFirst);
      const queue = createAudioQueue(createAndroidAudioBridge({ session: native, now: c.now, schedule: c.setTimer }));
      let blocked = false;
      let at = 0;
      for (let call = 1; call <= 4; call += 1) {
        const hold = rnd() * (rnd() < 0.5 ? 60 : 3000);
        c.setTimer(() => {
          const lease = queue.open(owner(call));
          let ended = false;
          void queue.start(lease).then((r) => {
            if (r.status === "done") {
              count.started += 1;
              blocked = false;
              if (native.sw === null || !native.sw.active) bad.push(`${seed}: started but native is not`);
              if (native.main.some((j) => j.name === "stop") && !ended) bad.push(`${seed}: an old stop is waiting`);
            } else if (r.status === "failed") {
              count.failed += 1;
              blocked = true;
            }
          });
          c.setTimer(() => {
            ended = true;
            queue.close(lease);
            void queue.stop(lease).then((r) => {
              if (r.status === "done") {
                count.stopped += 1;
                if (native.sw !== null && !clearsFirst) bad.push(`${seed}: stopped but native runs`);
              } else if (r.status === "failed") count.stopFailed += 1;
            });
          }, hold);
        }, at);
        at += hold + (rnd() < 0.5 ? 0 : rnd() * 50); // the next call begins at once, or a little after this one ended
      }
      await drain(c);
      if (native.sw !== null) bad.push(`${seed}: native still runs after every call ended`);
      if (blocked) count.runsBlocked += 1;
    }
    process.stdout.write(`${JSON.stringify({ clearsFirst, ...count, bad: bad.length, first: bad.slice(0, 3) })}\n`);
    expect(count.started).toBeGreaterThan(300);
    expect(count.failed).toBeGreaterThan(20);
    expect(bad).toEqual([]);
  }, 60_000);
});

const simple = () => {
  const c = new JumpClock();
  const native = { active: false, starts: 0, stops: 0 };
  const session: AndroidAudioSession = {
    configureAudio: async () => undefined,
    startAudioSession: async () => void ((native.active = true), (native.starts += 1)),
    stopAudioSession: async () => void ((native.active = false), (native.stops += 1)),
    getAudioOutputs: async () => (native.active ? ["earpiece", "speaker"] : []),
    selectAudioOutput: async () => undefined,
  };
  return { c, native, session };
};

test("F-T-039-441 a start that is ready natively is confirmed after the JS thread was stalled or paused past the deadline", async () => {
  const { c, native, session } = simple();
  let reads = 0;
  const slowFirst: AndroidAudioSession = { ...session, getAudioOutputs: async () => ((reads += 1) === 1 ? [] : session.getAudioOutputs()) };
  const queue = createAudioQueue(createAndroidAudioBridge({ session: slowFirst, now: c.now, schedule: c.setTimer }));
  const a = queue.open(owner(1));
  const start = queue.start(a);
  await flush(); // configured, started, first read was empty, the 25 ms wait is pending
  expect(native.active).toBe(true);
  expect(reads).toBe(1);
  c.skip(2100); // the app went to the background: RN pauses JS timers (JavaTimerManager.kt:72-76)
  const result = await settle(c, start);
  await settle(c, queue.stop(a));
  const next = await settle(c, queue.start(queue.open(owner(2))));
  expect({ result: result.status, next: next.status }).toEqual({ result: "done", next: "done" });
});

test("F-T-039-442 a start that never reached native does not block later calls", async () => {
  const { c, native, session } = simple();
  let failOnce = true;
  const flaky: AndroidAudioSession = {
    ...session,
    configureAudio: async () => {
      if (failOnce) {
        failOnce = false;
        throw new Error("x");
      }
    },
  };
  const queue = createAudioQueue(createAndroidAudioBridge({ session: flaky, now: c.now, schedule: c.setTimer }));
  const a = queue.open(owner(1));
  expect((await settle(c, queue.start(a))).status).toBe("failed");
  expect(native.starts).toBe(0);
  await settle(c, queue.stop(a));
  expect((await settle(c, queue.start(queue.open(owner(2))))).status).toBe("done");
});

test("an unconfirmed STOP recovers: the next call stops again, confirms, and starts", async () => {
  const { c, native, session } = simple();
  let stuck = true;
  const s: AndroidAudioSession = { ...session, stopAudioSession: async () => (stuck ? undefined : session.stopAudioSession()) };
  const queue = createAudioQueue(createAndroidAudioBridge({ session: s, now: c.now, schedule: c.setTimer }));
  const a = queue.open(owner(1));
  expect((await settle(c, queue.start(a))).status).toBe("done");
  expect((await settle(c, queue.stop(a))).status).toBe("failed");
  stuck = false;
  expect((await settle(c, queue.start(queue.open(owner(2))))).status).toBe("done");
  expect(native.starts).toBe(2);
});

test("F-T-039-443 speaker off returns to the headset that the default order prefers, not to the earpiece", async () => {
  const { c, session } = simple();
  const asked: string[] = [];
  const s: AndroidAudioSession = {
    ...session,
    getAudioOutputs: async () => ["bluetooth", "earpiece", "speaker"],
    selectAudioOutput: async (id) => void asked.push(id),
  };
  const bridge = createAndroidAudioBridge({ session: s, now: c.now, schedule: c.setTimer });
  await settle(c, bridge.start({ earpieceFirst: true }));
  await settle(c, bridge.setRoute("speaker"));
  await settle(c, bridge.setRoute("default"));
  expect(asked).toEqual(["speaker", "bluetooth"]);
});
