import {
  AUDIO_CONFIRM_TIMEOUT_MS,
  AUDIO_POLL_INTERVAL_MS,
  EARPIECE_FIRST_OUTPUTS,
  createAndroidAudioBridge,
  type AndroidAudioSession,
} from "../src/calls/androidAudioBridge";
import { createAudioQueue } from "../src/calls/audioQueue";
import { FakeClock } from "../test-support/callFakes";

/** Drives a `FakeClock` forward in poll steps while `promise` is pending, with no real timers or sleeps. */
async function settleWithClock<T>(clock: FakeClock, promise: Promise<T>, maxMs = AUDIO_CONFIRM_TIMEOUT_MS + 100): Promise<T> {
  let done = false;
  void promise.finally(() => {
    done = true;
  });
  let elapsed = 0;
  while (!done && elapsed <= maxMs) {
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    if (done) break;
    clock.advance(AUDIO_POLL_INTERVAL_MS);
    elapsed += AUDIO_POLL_INTERVAL_MS;
  }
  return promise;
}

function makeSession(overrides: Partial<AndroidAudioSession> = {}) {
  const order: string[] = [];
  const configs: unknown[] = [];
  const routes: string[] = [];
  const session: AndroidAudioSession = {
    configureAudio: async (config) => {
      order.push("configure");
      configs.push(config);
    },
    startAudioSession: async () => {
      order.push("start");
    },
    stopAudioSession: async () => {
      order.push("stop");
    },
    getAudioOutputs: async () => {
      order.push("read");
      return [];
    },
    selectAudioOutput: async (deviceId) => {
      order.push(`route:${deviceId}`);
      routes.push(deviceId);
    },
    ...overrides,
  };
  return { session, order, configs, routes };
}

describe("androidAudioBridge", () => {
  test("start calls configureAudio (earpiece before speaker), then startAudioSession, then reads outputs", async () => {
    const clock = new FakeClock();
    const s = makeSession({
      getAudioOutputs: async () => {
        s.order.push("read");
        return ["earpiece", "speaker"];
      },
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    const ack = await settleWithClock(clock, bridge.start({ earpieceFirst: true }));

    expect(ack).toEqual({ applied: true, sessionActive: true, route: "default" });
    expect(s.order).toEqual(["configure", "start", "read"]);
    expect(s.configs).toHaveLength(1);
    expect(s.configs[0]).toMatchObject({ android: { preferredOutputList: [...EARPIECE_FIRST_OUTPUTS] } });
    expect(EARPIECE_FIRST_OUTPUTS.indexOf("earpiece")).toBeLessThan(EARPIECE_FIRST_OUTPUTS.indexOf("speaker"));
  });

  test("start confirms a list that fills late before the 2-second deadline", async () => {
    const clock = new FakeClock();
    const startMs = clock.now();
    let reads = 0;
    const s = makeSession({
      getAudioOutputs: async () => {
        reads += 1;
        return reads >= 3 ? ["earpiece"] : [];
      },
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    const ack = await settleWithClock(clock, bridge.start({ earpieceFirst: true }));

    expect(ack).toEqual({ applied: true, sessionActive: true, route: "default" });
    expect(reads).toBe(3);
    expect(clock.now() - startMs).toBeLessThan(AUDIO_CONFIRM_TIMEOUT_MS);
  });

  test("start returns applied: false when the output list never fills within 2 seconds", async () => {
    const clock = new FakeClock();
    const startMs = clock.now();
    const s = makeSession({ getAudioOutputs: async () => [] });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    const ack = await settleWithClock(clock, bridge.start({ earpieceFirst: true }));

    expect(ack).toEqual({ applied: false, sessionActive: false, route: "default" });
    expect(clock.now() - startMs).toBeGreaterThanOrEqual(AUDIO_CONFIRM_TIMEOUT_MS);
  });

  test("start returns applied: false without leaking error text when getAudioOutputs throws", async () => {
    const clock = new FakeClock();
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const s = makeSession({ getAudioOutputs: async () => Promise.reject(new Error("SECRET_DEVICE_NAME")) });
      const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

      const ack = await settleWithClock(clock, bridge.start({ earpieceFirst: true }));

      expect(ack).toEqual({ applied: false, sessionActive: false, route: "default" });
      expect(logSpy).not.toHaveBeenCalled();
      expect(warnSpy).not.toHaveBeenCalled();
      expect(errSpy).not.toHaveBeenCalled();
    } finally {
      logSpy.mockRestore();
      warnSpy.mockRestore();
      errSpy.mockRestore();
    }
  });

  test("stop confirms empty list after a filled list was seen for this session", async () => {
    const clock = new FakeClock();
    let active = false;
    const s = makeSession({
      startAudioSession: async () => {
        active = true;
      },
      stopAudioSession: async () => {
        active = false;
      },
      getAudioOutputs: async () => (active ? ["earpiece"] : []),
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    expect(await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).toEqual({ applied: true, sessionActive: true, route: "default" });
    expect(await settleWithClock(clock, bridge.stop())).toEqual({ applied: true, sessionActive: false, route: "default" });
  });

  test("stop returns applied: false if the list was never filled after start (empty proves nothing)", async () => {
    const clock = new FakeClock();
    const s = makeSession({ getAudioOutputs: async () => [] });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    expect(await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).toEqual({ applied: false, sessionActive: false, route: "default" });
    expect(await settleWithClock(clock, bridge.stop())).toEqual({ applied: false, sessionActive: false, route: "default" });
  });

  test("stop returns applied: false if the list never empties within 2 seconds", async () => {
    const clock = new FakeClock();
    const s = makeSession({ getAudioOutputs: async () => ["earpiece"] });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    expect(await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).toEqual({ applied: true, sessionActive: true, route: "default" });
    const stopStartMs = clock.now();
    expect(await settleWithClock(clock, bridge.stop())).toEqual({ applied: false, sessionActive: true, route: "default" });
    expect(clock.now() - stopStartMs).toBeGreaterThanOrEqual(AUDIO_CONFIRM_TIMEOUT_MS);
  });

  test("setRoute asks native for the route and always returns applied: false with last confirmed sessionActive", async () => {
    const clock = new FakeClock();
    let active = false;
    const s = makeSession({
      startAudioSession: async () => {
        active = true;
      },
      stopAudioSession: async () => {
        active = false;
      },
      getAudioOutputs: async () => (active ? ["earpiece", "speaker"] : []),
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    // Before start: sessionActive must be false.
    expect(await bridge.setRoute("speaker")).toEqual({ applied: false, sessionActive: false, route: "default" });
    expect(s.routes).toEqual(["speaker"]);

    await settleWithClock(clock, bridge.start({ earpieceFirst: true }));
    expect(await bridge.setRoute("speaker")).toEqual({ applied: false, sessionActive: true, route: "default" });
    expect(await bridge.setRoute("default")).toEqual({ applied: false, sessionActive: true, route: "default" });
    expect(s.routes).toEqual(["speaker", "speaker", "earpiece"]);
  });

  test("stop(A) then start(B): B starts only after A is confirmed stopped", async () => {
    const clock = new FakeClock();
    const events: string[] = [];
    let stopReads = 0;
    let active = false;
    const s = makeSession({
      startAudioSession: async () => {
        events.push("start");
        active = true;
      },
      stopAudioSession: async () => {
        events.push("stop");
      },
      getAudioOutputs: async () => {
        if (!active) return [];
        if (events.filter((e) => e === "stop").length > 0 && events.filter((e) => e === "start").length === 1) {
          stopReads += 1;
          if (stopReads >= 2) {
            active = false;
            return [];
          }
          return ["earpiece"];
        }
        return ["earpiece"];
      },
    });
    const queue = createAudioQueue(createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer }));
    const a = queue.open({ sessionId: "S1", callId: "call_A", gen: 1 });
    expect(await settleWithClock(clock, queue.start(a))).toMatchObject({ status: "done" });

    const b = queue.open({ sessionId: "S1", callId: "call_B", gen: 2 });
    const stopPromise = queue.stop(a);
    const bStartPromise = queue.start(b);

    expect(await settleWithClock(clock, Promise.all([stopPromise, bStartPromise]))).toMatchObject([
      { status: "done" },
      { status: "done" },
    ]);
    expect(events).toEqual(["start", "stop", "start"]);
    expect(stopReads).toBe(2);
  });

  test("stop(A) unconfirmed then start(B): B fails closed and never starts", async () => {
    const clock = new FakeClock();
    const events: string[] = [];
    const s = makeSession({
      startAudioSession: async () => {
        events.push("start");
      },
      stopAudioSession: async () => {
        events.push("stop");
      },
      getAudioOutputs: async () => ["earpiece"], // never empties
    });
    const queue = createAudioQueue(createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer }));
    const a = queue.open({ sessionId: "S1", callId: "call_A", gen: 1 });
    expect(await settleWithClock(clock, queue.start(a))).toMatchObject({ status: "done" });

    const b = queue.open({ sessionId: "S1", callId: "call_B", gen: 2 });
    expect(await settleWithClock(clock, queue.stop(a), AUDIO_CONFIRM_TIMEOUT_MS + 200)).toEqual({ status: "failed" });
    expect(await settleWithClock(clock, queue.start(b), AUDIO_CONFIRM_TIMEOUT_MS + 200)).toEqual({ status: "failed" });
    expect(events.filter((e) => e === "start")).toHaveLength(1);
  });

  test("hanging getAudioOutputs times out with applied: false and a late answer does not change state", async () => {
    const clock = new FakeClock();
    const startMs = clock.now();
    let resolveLate!: (outputs: readonly string[]) => void;
    const s = makeSession({
      getAudioOutputs: () =>
        new Promise<readonly string[]>((resolve) => {
          resolveLate = resolve;
        }),
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    const ack = await settleWithClock(clock, bridge.start({ earpieceFirst: true }));
    expect(ack).toEqual({ applied: false, sessionActive: false, route: "default" });
    expect(clock.now() - startMs).toBeGreaterThanOrEqual(AUDIO_CONFIRM_TIMEOUT_MS);

    // A late non-empty answer must NOT retroactively confirm the session as started or filled.
    resolveLate(["earpiece"]);
    await Promise.resolve();
    await Promise.resolve();
    expect(await bridge.setRoute("speaker")).toEqual({ applied: false, sessionActive: false, route: "default" });
  });

  test.each(["configureAudio", "startAudioSession", "stopAudioSession"] as const)(
    "hanging %s times out with applied: false and does not hang the queue",
    async (method) => {
      const clock = new FakeClock();
      let active = false;
      const never = () => new Promise<void>(() => undefined);
      const s = makeSession({
        startAudioSession: async () => {
          active = true;
        },
        getAudioOutputs: async () => (active ? ["earpiece"] : []),
      });
      const overridden = { ...s.session, [method]: never } as AndroidAudioSession;
      const bridge = createAndroidAudioBridge({ session: overridden, now: clock.now, schedule: clock.setTimer });

      if (method === "stopAudioSession") {
        expect(await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).toEqual({ applied: true, sessionActive: true, route: "default" });
        const stopStartMs = clock.now();
        expect(await settleWithClock(clock, bridge.stop())).toEqual({ applied: false, sessionActive: true, route: "default" });
        expect(clock.now() - stopStartMs).toBeGreaterThanOrEqual(AUDIO_CONFIRM_TIMEOUT_MS);
      } else {
        const startMs = clock.now();
        expect(await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).toEqual({ applied: false, sessionActive: false, route: "default" });
        expect(clock.now() - startMs).toBeGreaterThanOrEqual(AUDIO_CONFIRM_TIMEOUT_MS);
      }
    },
  );

  test("known limit: after an unconfirmed start that did start natively, stop cannot confirm and later calls fail closed", async () => {
    const clock = new FakeClock();
    const events: string[] = [];
    let startedOnNative = false;
    const s = makeSession({
      startAudioSession: async () => {
        events.push("start");
        startedOnNative = true;
      },
      stopAudioSession: async () => {
        events.push("stop");
        startedOnNative = false;
      },
      // Always returns [] (e.g. device callback never arrived before deadline).
      getAudioOutputs: async () => [],
    });
    const queue = createAudioQueue(createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer }));

    const a = queue.open({ sessionId: "S1", callId: "call_A", gen: 1 });
    expect(await settleWithClock(clock, queue.start(a))).toEqual({ status: "failed" });
    expect(startedOnNative).toBe(true);

    // Stop asks native to stop, but because hadFilled is false an empty list cannot prove stopped.
    expect(await settleWithClock(clock, queue.stop(a))).toEqual({ status: "failed" });

    // Every later call fails closed because call A's native session is never confirmed stopped.
    const b = queue.open({ sessionId: "S1", callId: "call_B", gen: 2 });
    expect(await settleWithClock(clock, queue.start(b))).toEqual({ status: "failed" });
    expect(events.filter((e) => e === "start")).toHaveLength(1);
  });

  test("hanging selectAudioOutput times out with applied: false and does not hang the queue", async () => {
    const clock = new FakeClock();
    const s = makeSession({
      selectAudioOutput: () => new Promise<void>(() => undefined),
      getAudioOutputs: async () => ["earpiece", "speaker"],
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    expect(await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).toEqual({ applied: true, sessionActive: true, route: "default" });
    const startMs = clock.now();
    expect(await settleWithClock(clock, bridge.setRoute("speaker"))).toEqual({ applied: false, sessionActive: true, route: "default" });
    expect(clock.now() - startMs).toBeGreaterThanOrEqual(AUDIO_CONFIRM_TIMEOUT_MS);
  });
});
