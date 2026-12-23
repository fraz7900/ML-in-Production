/**
 * Opus round-2 probes for PR #201 (head fbc48aad), sound bridge. Copy to `apps/mobile/__tests__/`.
 *
 * `Phone` models AudioSwitchManager.java:127-181 and LivekitReactNativeModule.kt:119-134:
 * - start(): tests `audioSwitch == null` on the caller's thread, clears the handler, posts at the front;
 * - stop(): clears the handler, posts at the front;
 * - configure/start/stop are void native methods: the JS promise resolves without waiting for the main thread;
 * - the output list fills only at a later device callback.
 * "F-T-039-481" is RED on that head. Everything else is GREEN.
 */
import { AUDIO_CONFIRM_TIMEOUT_MS, AUDIO_FINAL_READ_TIMEOUT_MS, createAndroidAudioBridge, type AndroidAudioSession } from "../src/calls/androidAudioBridge";
import { createAudioQueue, type AudioAck } from "../src/calls/audioQueue";
import { FakeClock } from "../test-support/callFakes";

const LIMIT = AUDIO_CONFIRM_TIMEOUT_MS + AUDIO_FINAL_READ_TIMEOUT_MS;

class Phone {
  running = false;
  outputs: string[] = [];
  mainBlocked = false;
  callbackLost = false;
  configure: () => Promise<void> = async () => undefined;
  starts = 0;
  private handler: (() => void)[] = [];
  /** One step of the Android main thread. */
  main(): void {
    if (this.mainBlocked) return;
    const job = this.handler.shift();
    if (job !== undefined) return job();
    if (this.running && !this.callbackLost) this.outputs = ["earpiece", "speaker"];
  }
  /** What will be true once the main thread has drained. */
  drained(): boolean {
    const blocked = this.mainBlocked;
    this.mainBlocked = false;
    for (let i = 0; i < 5; i += 1) this.main();
    this.mainBlocked = blocked;
    return this.running;
  }
  readonly session: AndroidAudioSession = {
    configureAudio: () => this.configure(),
    startAudioSession: async () => {
      this.starts += 1;
      if (this.running) return;
      this.handler = [() => void (this.running = true)];
    },
    stopAudioSession: async () => {
      this.handler = [
        () => {
          this.running = false;
          this.outputs = [];
        },
      ];
    },
    getAudioOutputs: async () => [...this.outputs],
    selectAudioOutput: async () => undefined,
  };
}

async function settle<T>(clock: FakeClock, phone: Phone, promise: Promise<T>): Promise<T> {
  let done = false;
  void promise.finally(() => (done = true));
  for (let i = 0; i < 2_000 && !done; i += 1) {
    for (let j = 0; j < 12; j += 1) await Promise.resolve();
    if (done) break;
    phone.main();
    clock.advance(5);
  }
  if (!done) throw new Error("never settled");
  return promise;
}

const setup = () => {
  const clock = new FakeClock();
  const phone = new Phone();
  const bridge = createAndroidAudioBridge({ session: phone.session, now: clock.now, schedule: clock.setTimer });
  const run = (step: "start" | "stop"): Promise<AudioAck> => settle(clock, phone, step === "start" ? bridge.start({ earpieceFirst: true }) : bridge.stop());
  return { clock, phone, bridge, run };
};
const boom = async (): Promise<void> => {
  throw new Error("configure");
};

test("F-T-039-481 configureAudio answers after the time is over: startAudioSession is never called, so stop may confirm (D-307, 2)", async () => {
  const { clock, phone, run } = setup();
  phone.configure = async () => clock.skip(AUDIO_CONFIRM_TIMEOUT_MS + 1); // the first load of the SDK, or a frozen app; no JS timer ran
  expect((await run("start")).applied).toBe(false);
  expect(phone.starts).toBe(0);
  expect(await run("stop")).toMatchObject({ applied: true, sessionActive: false });
});

test("F-T-039-481 the same through the queue: the next call must not be refused", async () => {
  const { clock, phone, bridge } = setup();
  phone.configure = async () => clock.skip(AUDIO_CONFIRM_TIMEOUT_MS + 1);
  const queue = createAudioQueue(bridge);
  expect(await settle(clock, phone, queue.start(queue.open({ sessionId: "S", callId: "A", gen: 1 })))).toEqual({ status: "failed" });
  phone.configure = async () => undefined;
  expect(phone.starts).toBe(0);
  expect(await settle(clock, phone, queue.start(queue.open({ sessionId: "S", callId: "B", gen: 1 })))).toMatchObject({ status: "done" });
});

test("a start that was never confirmed, then a failed configure: stop stays unconfirmed", async () => {
  const { phone, run } = setup();
  phone.callbackLost = true;
  expect((await run("start")).applied).toBe(false);
  expect(phone.running).toBe(true);
  phone.configure = boom;
  expect((await run("start")).applied).toBe(false);
  expect((await run("stop")).applied).toBe(false);
});

test("a confirmed start, a failed second start: stop does not say stopped while the main thread is blocked", async () => {
  const { phone, run } = setup();
  expect((await run("start")).applied).toBe(true);
  phone.configure = boom;
  expect((await run("start")).applied).toBe(false);
  phone.mainBlocked = true;
  expect((await run("stop")).applied).toBe(false);
  expect(phone.running).toBe(true);
});

test("after a confirmed stop, a failed configure and a stop: truthful, and the next start works", async () => {
  const { phone, run } = setup();
  await run("start");
  expect((await run("stop")).applied).toBe(true);
  phone.configure = boom;
  await run("start");
  expect((await run("stop")).applied).toBe(true);
  expect(phone.drained()).toBe(false);
  phone.configure = async () => undefined;
  expect((await run("start")).applied).toBe(true);
  expect(phone.drained()).toBe(true);
});

test.each(["start", "stop"] as const)("%s ends within 2 s plus 250 ms on a phone that never answers the read", async (step) => {
  const { clock, phone, bridge, run } = setup();
  if (step === "stop") await run("start");
  phone.session.getAudioOutputs = () => new Promise(() => undefined);
  const from = clock.now();
  expect((await settle(clock, phone, step === "start" ? bridge.start({ earpieceFirst: true }) : bridge.stop())).applied).toBe(false);
  expect(clock.now() - from).toBeLessThanOrEqual(LIMIT + 5);
});

/** Orders the app can produce: the real queue in front, one lease per call, each call starts once and stops once. */
test("3000 random runs through the queue: never 'done' for a stop while the session runs, never two owners", async () => {
  let seed = 7;
  const random = (): number => (seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648;
  const counts = { started: 0, stopped: 0, failedStart: 0, failedStop: 0, stoppedWithoutStart: 0, finalReads: 0 };
  for (let round = 0; round < 3_000; round += 1) {
    const { clock, phone, bridge } = setup();
    const queue = createAudioQueue(bridge);
    const read = phone.session.getAudioOutputs;
    for (let call = 0; call < 4; call += 1) {
      const shake = (): void => {
        phone.mainBlocked = random() < 0.15;
        phone.callbackLost = random() < 0.1;
        const kind = random();
        phone.configure =
          kind < 0.15 ? boom : kind < 0.25 ? () => new Promise(() => undefined) : kind < 0.3 ? async () => clock.skip(2_001) : async () => undefined;
        const pause = random() < 0.2;
        let reads = 0;
        phone.session.getAudioOutputs = async () => {
          reads += 1;
          const list = await read();
          if (pause && reads === 1) {
            clock.skip(2_500); // the app was paused; the main thread went on
            counts.finalReads += 1;
            phone.main();
            phone.main();
          }
          return list;
        };
      };
      const lease = queue.open({ sessionId: "S", callId: `${call}`, gen: 1 });
      shake();
      const startsBefore = phone.starts;
      const started = await settle(clock, phone, queue.start(lease));
      if (started.status === "done") {
        counts.started += 1;
        expect(phone.drained()).toBe(true);
      } else counts.failedStart += 1;
      shake();
      const never = phone.starts === startsBefore;
      queue.close(lease);
      const stopped = await settle(clock, phone, queue.stop(lease));
      if (stopped.status === "done") {
        counts.stopped += 1;
        if (never) counts.stoppedWithoutStart += 1;
        expect(phone.running).toBe(false);
        expect(phone.drained()).toBe(false);
      } else counts.failedStop += 1;
    }
  }
  console.info(JSON.stringify(counts));
  expect(Math.min(counts.started, counts.stopped, counts.failedStop, counts.stoppedWithoutStart, counts.finalReads)).toBeGreaterThan(50);
});

// F-T-039-483: proposed tests, GREEN on the head; each is the only one that turns red for its broken copy (B06, B07).
test("F-T-039-483 the last read has at most 250 ms (D-307, 1)", () => {
  expect(AUDIO_FINAL_READ_TIMEOUT_MS).toBe(250);
});

test("F-T-039-483 the app is paused while the bridge waits for its next look: one last read confirms the start", async () => {
  const { clock, phone, bridge } = setup();
  const starting = bridge.start({ earpieceFirst: true });
  for (let i = 0; i < 40; i += 1) await Promise.resolve(); // the first read was empty; the 25 ms timer is waiting
  expect(clock.pendingTimers()).toBe(1);
  phone.main();
  phone.main(); // the session runs and the list is filled
  clock.skip(AUDIO_CONFIRM_TIMEOUT_MS + 500);
  expect((await settle(clock, phone, starting)).applied).toBe(true);
});
