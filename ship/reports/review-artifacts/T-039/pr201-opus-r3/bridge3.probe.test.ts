import { createAndroidAudioBridge, type AndroidAudioSession } from "../src/calls/androidAudioBridge";
import { createAudioQueue } from "../src/calls/audioQueue";
import { FakeClock } from "../test-support/callFakes";

async function settle<T>(clock: FakeClock, p: Promise<T>): Promise<T> {
  let done = false;
  void p.then(() => (done = true), () => (done = true));
  for (let i = 0; i < 400 && !done; i += 1) {
    for (let k = 0; k < 20; k += 1) await Promise.resolve();
    if (!done) clock.advance(25);
  }
  if (!done) throw new Error("never settled");
  return p;
}
const lcg = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const never = <T,>(): Promise<T> => new Promise<T>(() => undefined);

type Step = "ok" | "reject" | "throw" | "hang" | "freeze" | "late";
/** Every way a start can go: is the mark there exactly when startAudioSession was entered? Outputs stay empty, so stop
 *  can only confirm by D-307 (2). */
describe("start mark == startAudioSession was called", () => {
  const steps: Step[] = ["ok", "reject", "throw", "hang", "freeze", "late"];
  for (const c of steps) for (const s of steps) {
    test(`configure ${c}, start ${s}`, async () => {
      const clock = new FakeClock();
      let calls = 0;
      const act = (step: Step): Promise<void> => {
        if (step === "throw") throw new Error("x");
        if (step === "reject") return Promise.reject(new Error("x"));
        if (step === "hang") return never();
        if (step === "freeze") clock.skip(2_001);
        if (step === "late") return new Promise((r) => void clock.setTimer(r, 3_000));
        return Promise.resolve();
      };
      const session: AndroidAudioSession = {
        configureAudio: () => act(c),
        startAudioSession: () => {
          calls += 1;
          return act(s);
        },
        stopAudioSession: async () => undefined,
        getAudioOutputs: async () => [],
        selectAudioOutput: async () => undefined,
      };
      const b = createAndroidAudioBridge({ session, now: clock.now, schedule: clock.setTimer });
      expect((await settle(clock, b.start({ earpieceFirst: true }))).applied).toBe(false);
      expect(calls).toBe(c === "ok" ? 1 : 0);
      clock.advance(5_000); // anything late lands now
      for (let k = 0; k < 40; k += 1) await Promise.resolve();
      expect(calls).toBe(c === "ok" ? 1 : 0); // a late configure never starts a session
      expect((await settle(clock, b.stop())).applied).toBe(calls === 0);
      expect((await settle(clock, b.stop())).applied).toBe(calls === 0);
    });
  }

  test("exact edge: configure answers at 1,999 ms starts; at 2,000 ms does not", async () => {
    for (const [ms, want] of [[1_999, 1], [2_000, 0]] as const) {
      const clock = new FakeClock();
      let calls = 0;
      const session: AndroidAudioSession = {
        configureAudio: async () => clock.skip(ms),
        startAudioSession: async () => {
          calls += 1;
        },
        stopAudioSession: async () => undefined,
        getAudioOutputs: async () => [],
        selectAudioOutput: async () => undefined,
      };
      const b = createAndroidAudioBridge({ session, now: clock.now, schedule: clock.setTimer });
      await settle(clock, b.start({ earpieceFirst: true }));
      expect(calls).toBe(want);
      expect((await settle(clock, b.stop())).applied).toBe(want === 0);
    }
  });
});

/** Random orders against a small model of AudioSwitchManager: start and stop are posted in order to a main thread, and
 *  the list fills some time after. A timer stands for the main thread, so a frozen app delays it too. */
test("random orders: 'stopped' only by the two cases of D-307", async () => {
  let byMark = 0;
  let byList = 0;
  let refused = 0;
  let started = 0;
  let runningAtMark = 0;
  let unproven = 0;
  let stops = 0;
  let runningAtList = 0;
  for (let seed = 1; seed <= 3_000; seed += 1) {
    const rnd = lcg(seed);
    const clock = new FakeClock();
    let running = false;
    let filledAt = Infinity;
    let lastRun = 0;
    let callsSinceStop = 0;
    let filledSeen = false;
    const post = (run: () => void): void => {
      lastRun = Math.max(lastRun, clock.now() + (rnd() < 0.15 ? 2_500 : rnd() * 80));
      clock.setTimer(run, lastRun - clock.now());
    };
    const mood = async (dispatch: () => void): Promise<void> => {
      const r = rnd();
      if (r < 0.07) throw new Error("before");
      if (r < 0.14) clock.skip(rnd() * 3_000);
      dispatch();
      if (r > 0.93) throw new Error("after");
      if (r > 0.87) return never();
      if (r > 0.82) clock.skip(rnd() * 3_000);
    };
    const session: AndroidAudioSession = {
      configureAudio: () => mood(() => undefined),
      startAudioSession: () => {
        callsSinceStop += 1;
        filledSeen = false;
        return mood(() =>
          post(() => {
            running = true;
            filledAt = clock.now() + (rnd() < 0.1 ? 3_000 : rnd() * 60);
          }),
        );
      },
      stopAudioSession: () =>
        mood(() =>
          post(() => {
            running = false;
            filledAt = Infinity;
          }),
        ),
      getAudioOutputs: async () => {
        if (rnd() < 0.02) clock.skip(rnd() * 3_000);
        const out = running && clock.now() >= filledAt ? ["earpiece"] : [];
        if (out.length > 0) filledSeen = true;
        return out;
      },
      selectAudioOutput: async () => undefined,
    };
    const bridge = createAndroidAudioBridge({ session, now: clock.now, schedule: clock.setTimer });
    const checked = {
      ...bridge,
      stop: async () => {
        stops += 1;
        const ack = await bridge.stop();
        if (!ack.applied) {
          refused += 1;
          return ack;
        }
        if (callsSinceStop === 0) {
          byMark += 1;
          if (running) runningAtMark += 1;
        } else {
          if (!filledSeen) unproven += 1; // counted, not thrown: the queue would swallow a throw here
          byList += 1;
          if (running) runningAtList += 1;
        }
        callsSinceStop = 0;
        return ack;
      },
    };
    const queue = createAudioQueue(checked);
    for (let call = 1; call <= 4; call += 1) {
      const lease = queue.open({ sessionId: "S", callId: `c${call}`, gen: call });
      const r = await settle(clock, queue.start(lease));
      if (r.status === "done") started += 1;
      if (rnd() < 0.5) clock.advance(rnd() * 400);
      queue.close(lease);
      await settle(clock, queue.stop(lease));
    }
  }
  process.stdout.write(
    `RANDOM mark=${byMark} list=${byList} refused=${refused} started=${started} runningAtMark=${runningAtMark} runningAtList=${runningAtList} unproven=${unproven} stops=${stops}\n`,
  );
  for (const n of [byMark, byList, refused, started]) expect(n).toBeGreaterThan(100);
  expect(byMark + byList + refused).toBe(stops); // every stop was judged
  expect({ runningAtMark, runningAtList, unproven }).toEqual({ runningAtMark: 0, runningAtList: 0, unproven: 0 });
});
