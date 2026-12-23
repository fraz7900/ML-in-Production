// D-326 judged against a model of the installed native code (LivekitReactNativeModule.kt, AudioSwitchManager.java, and
// AbstractAudioSwitch's compiled code): one module thread in order, a main thread with its own delays, start() skipped
// while a switch exists, stop() cancelling queued posts, the list filling only after start. JS is paused at random:
// "frozen" holds timers and answers, "timers" holds timers only (React Native in the background). On waking, due
// answers and due timers run in random order.
import { createAndroidAudioBridge, type AndroidAudioSession } from "../src/calls/androidAudioBridge";
import { createAudioQueue } from "../src/calls/audioQueue";

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Event = { at: number; key: number; run: () => void; dead?: boolean };

class World {
  t = 0;
  private events: Event[] = [];
  private moduleFree = 0;
  private posts: Event[] = [];
  sw: { filled: boolean } | null = null;
  startsPosted = 0;
  stopsPosted = 0;
  constructor(readonly r: () => number, readonly pauses: { from: number; to: number; timersOnly: boolean }[]) {}

  at(at: number, run: () => void): Event {
    const event = { at, key: this.r(), run };
    this.events.push(event);
    return event;
  }
  js(at: number, timer: boolean, run: () => void): Event {
    const pause = this.pauses.find((p) => at >= p.from && at < p.to && (timer || !p.timersOnly));
    return this.at(pause ? pause.to : at, run);
  }
  /** Main-thread delay: usually short, sometimes longer than the whole limit. */
  private mainDelay(): number {
    const x = this.r();
    return x < 0.8 ? x * 30 : x < 0.9 ? 1_500 + this.r() * 900 : 2_000 + this.r() * 3_000;
  }
  private onModule(run: () => void): void {
    this.moduleFree = Math.max(this.moduleFree, this.t) + this.r() * 5;
    this.at(this.moduleFree, run);
  }
  private post(kind: "start" | "stop", run: () => void): void {
    for (const p of this.posts) p.dead = true;
    const e = this.at(this.t + this.mainDelay(), () => {
      this.posts = this.posts.filter((p) => p !== e);
      run();
    });
    this.postKind = kind;
    this.posts = [e];
  }
  private postKind: "start" | "stop" = "stop";
  /** The kind of the one queued main-thread post. A queued stop is harmless when the switch is gone: a later start cancels it. */
  pending(): "start" | "stop" | null {
    return this.posts.some((p) => !p.dead) ? this.postKind : null;
  }
  session(): AndroidAudioSession {
    return {
      configureAudio: async () => undefined,
      startAudioSession: async () =>
        this.onModule(() => {
          if (this.sw !== null) return;
          this.startsPosted += 1;
          this.post("start", () => {
            const sw = { filled: false };
            this.sw = sw;
            this.at(this.t + this.r() * 40, () => void (sw.filled = true));
          });
        }),
      stopAudioSession: async () =>
        this.onModule(() => {
          this.stopsPosted += 1;
          this.post("stop", () => void (this.sw = null));
        }),
      getAudioOutputs: () =>
        new Promise((resolve) =>
          this.onModule(() => {
            const list = this.sw?.filled ? ["earpiece", "speaker"] : [];
            const slow = this.r() < 0.05 ? this.r() * 2_600 : this.r() * 5;
            this.js(this.t + slow, false, () => resolve(list));
          }),
        ),
      selectAudioOutput: async () => undefined,
    };
  }
  schedule = (run: () => void, delay: number): (() => void) => {
    const e = this.js(this.t + delay, true, run);
    return () => void (e.dead = true);
  };
  async drain(until: () => boolean): Promise<void> {
    for (let steps = 0; steps < 20_000; steps += 1) {
      for (let i = 0; i < 25; i += 1) await Promise.resolve();
      if (until()) return;
      this.events = this.events.filter((e) => !e.dead);
      if (this.events.length === 0) return;
      this.events.sort((a, b) => a.at - b.at || a.key - b.key);
      const next = this.events.shift() as Event;
      this.t = Math.max(this.t, next.at);
      next.run();
    }
    throw new Error("model did not settle");
  }
}

const RUNS = 2_000;

test(`${RUNS} random runs: 'done' always matches the phone, late answers included`, async () => {
  const wrong: string[] = [];
  const seen = { startDone: 0, startFailed: 0, stopDone: 0, stopFailed: 0, lateStart: 0, lateStop: 0, leftOn: 0, closedDuringStart: 0, secondStopQueued: 0 };
  for (let seed = 1; seed <= RUNS; seed += 1) {
    const r = rng(seed);
    const pauses: { from: number; to: number; timersOnly: boolean }[] = [];
    let from = 0;
    for (let i = 0; i < 4; i += 1) {
      from += r() * 3_000;
      const to = from + 200 + r() * 6_000;
      pauses.push({ from, to, timersOnly: r() < 0.5 });
      from = to;
    }
    const w = new World(r, pauses);
    const queue = createAudioQueue(createAndroidAudioBridge({ session: w.session(), now: () => w.t, schedule: w.schedule }));
    for (let call = 1; call <= 3; call += 1) {
      const lease = queue.open({ sessionId: "s", callId: String(call), gen: call });
      const command = async (op: "start" | "stop"): Promise<string> => {
        const began = w.t;
        let status = "";
        void queue[op](lease).then((x) => void (status = x.status));
        await w.drain(() => status !== "");
        const late = w.t - began > 2_300;
        if (op === "start" && status === "done") {
          seen.startDone += 1;
          if (late) seen.lateStart += 1;
          if (w.sw === null || w.pending() !== null) wrong.push(`seed ${seed} call ${call}: start done, phone off`);
        } else if (op === "start") seen.startFailed += 1;
        if (op === "stop" && status === "done") {
          seen.stopDone += 1;
          if (late) seen.lateStop += 1;
          if (w.sw !== null || w.pending() === "start") wrong.push(`seed ${seed} call ${call}: stop done, phone on`);
          else if (w.pending() === "stop") seen.secondStopQueued += 1;
        } else if (op === "stop") seen.stopFailed += 1;
        return status;
      };
      if (r() < 0.25) w.at(w.t + r() * 3_000, () => queue.close(lease)); // the call ends while the start waits
      if ((await command("start")) === "stale") seen.closedDuringStart += 1;
      if (r() < 0.3) {
        const wake = w.t + r() * 1_500;
        let woke = false;
        w.at(wake, () => void (woke = true));
        await w.drain(() => woke);
      }
      queue.close(lease);
      await command("stop");
    }
    await w.drain(() => false);
    if (w.sw !== null) {
      seen.leftOn += 1;
      wrong.push(`seed ${seed}: session left on after the last stop`);
    }
  }
  if (process.env.D326_PRINT) process.stdout.write(`D326 ${JSON.stringify(seen)}\n`);
  expect(wrong.slice(0, 5)).toEqual([]);
  // Not vacuous: the case D-326 is about really happened, in both directions.
  expect(seen.lateStart).toBeGreaterThan(50);
  expect(seen.lateStop).toBeGreaterThan(50);
  expect(seen.closedDuringStart).toBeGreaterThan(50);
});
