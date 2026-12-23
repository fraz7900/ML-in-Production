import {
  AUDIO_CONFIRM_TIMEOUT_MS,
  AUDIO_FINAL_READ_TIMEOUT_MS,
  AUDIO_POLL_INTERVAL_MS,
  EARPIECE_FIRST_OUTPUTS,
  createAndroidAudioBridge,
  type AndroidAudioSession,
} from "../src/calls/androidAudioBridge";
import { createAudioQueue } from "../src/calls/audioQueue";
import { FakeClock } from "../test-support/callFakes";

/** Drives a `FakeClock` forward in poll steps while `promise` is pending, with no real timers or sleeps. */
async function settleWithClock<T>(
  clock: FakeClock,
  promise: Promise<T>,
  maxMs = AUDIO_CONFIRM_TIMEOUT_MS + AUDIO_FINAL_READ_TIMEOUT_MS + 100,
): Promise<T> {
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

  // F-T-039-446 (A14): pins the 2-second deadline constant from D-272.
  test("AUDIO_CONFIRM_TIMEOUT_MS is 2 seconds", () => {
    expect(AUDIO_CONFIRM_TIMEOUT_MS).toBe(2_000);
  });

  // F-T-039-446 (A10): confirmed stop clears sessionActive.
  test("confirmed stop sets sessionActive back to false", async () => {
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
    expect(await bridge.setRoute("speaker")).toEqual({ applied: false, sessionActive: false, route: "default" });
  });

  // F-T-039-446 (A02, A08, A09) & F-T-039-442: configureAudio failure never calls startAudioSession, and stop confirms.
  test("F-T-039-442: failed configureAudio never starts native audio, so stop confirms and the next call works", async () => {
    const clock = new FakeClock();
    let failConfigure = true;
    const events: string[] = [];
    let active = false;
    const s = makeSession({
      configureAudio: async () => {
        events.push("configure");
        if (failConfigure) throw new Error("configure_boom");
      },
      startAudioSession: async () => {
        events.push("start");
        active = true;
      },
      stopAudioSession: async () => {
        events.push("stop");
        active = false;
      },
      getAudioOutputs: async () => (active ? ["earpiece"] : []),
    });
    const queue = createAudioQueue(createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer }));

    const a = queue.open({ sessionId: "S1", callId: "call_A", gen: 1 });
    expect(await settleWithClock(clock, queue.start(a))).toEqual({ status: "failed" });
    expect(events).toEqual(["configure"]); // startAudioSession was never called

    failConfigure = false;
    const b = queue.open({ sessionId: "S1", callId: "call_B", gen: 2 });
    // Queue re-checks quiescence via stop(), which confirms because startAudioSession was never dispatched.
    expect(await settleWithClock(clock, queue.start(b))).toMatchObject({ status: "done" });
    expect(events).toEqual(["configure", "stop", "configure", "start"]);
  });

  test("F-T-039-442: configureAudio that times out and resolves later never counts as started", async () => {
    const clock = new FakeClock();
    let resolveLate!: () => void;
    let first = true;
    const events: string[] = [];
    const s = makeSession({
      configureAudio: () => {
        events.push("configure");
        if (first) {
          first = false;
          return new Promise<void>((resolve) => {
            resolveLate = resolve;
          });
        }
        return Promise.resolve();
      },
      startAudioSession: async () => {
        events.push("start");
      },
      stopAudioSession: async () => {
        events.push("stop");
      },
      getAudioOutputs: async () => [],
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    expect(await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).toEqual({ applied: false, sessionActive: false, route: "default" });
    resolveLate();
    await Promise.resolve();
    expect(await settleWithClock(clock, bridge.stop())).toEqual({ applied: true, sessionActive: false, route: "default" });
    expect(events).toEqual(["configure", "stop"]);
  });

  // F-T-039-441: one final bounded read after deadline saves a start/stop paused in the background.
  test("F-T-039-441: start performs one final read after the deadline passes (e.g. JS paused in background)", async () => {
    const clock = new FakeClock();
    let reads = 0;
    const s = makeSession({
      getAudioOutputs: async () => {
        reads += 1;
        if (reads === 1) {
          clock.skip(AUDIO_CONFIRM_TIMEOUT_MS + 500); // simulate JS pause with no timers firing
          return [];
        }
        return ["earpiece"];
      },
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    expect(await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).toEqual({ applied: true, sessionActive: true, route: "default" });
    expect(reads).toBe(2);
  });

  test("F-T-039-441: stop performs one final read after the deadline passes", async () => {
    const clock = new FakeClock();
    let active = false;
    let stopReads = 0;
    const s = makeSession({
      startAudioSession: async () => {
        active = true;
      },
      stopAudioSession: async () => {
        active = false;
      },
      getAudioOutputs: async () => {
        if (active) return ["earpiece"];
        stopReads += 1;
        if (stopReads === 1) {
          clock.skip(AUDIO_CONFIRM_TIMEOUT_MS + 500);
          return ["earpiece"];
        }
        return [];
      },
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    expect(await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).toEqual({ applied: true, sessionActive: true, route: "default" });
    expect(await settleWithClock(clock, bridge.stop())).toEqual({ applied: true, sessionActive: false, route: "default" });
    expect(stopReads).toBe(2);
  });

  test("F-T-039-441: start does one final read when an in-flight read times out after a pause", async () => {
    const clock = new FakeClock();
    let reads = 0;
    const s = makeSession({
      getAudioOutputs: () => {
        reads += 1;
        if (reads === 1) return new Promise<readonly string[]>(() => undefined); // in-flight when deadline timer fires
        return Promise.resolve(["earpiece"]);
      },
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    expect(await settleWithClock(clock, bridge.start({ earpieceFirst: true }), AUDIO_CONFIRM_TIMEOUT_MS + AUDIO_FINAL_READ_TIMEOUT_MS + 100)).toEqual({
      applied: true,
      sessionActive: true,
      route: "default",
    });
    expect(reads).toBe(2);
  });

  test("F-T-039-441: stop does one final read when an in-flight read times out after a pause", async () => {
    const clock = new FakeClock();
    let active = false;
    let stopReads = 0;
    const s = makeSession({
      startAudioSession: async () => {
        active = true;
      },
      stopAudioSession: async () => {
        active = false;
      },
      getAudioOutputs: () => {
        if (active) return Promise.resolve(["earpiece"]);
        stopReads += 1;
        if (stopReads === 1) return new Promise<readonly string[]>(() => undefined);
        return Promise.resolve([]);
      },
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    expect(await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).toEqual({ applied: true, sessionActive: true, route: "default" });
    expect(await settleWithClock(clock, bridge.stop(), AUDIO_CONFIRM_TIMEOUT_MS + AUDIO_FINAL_READ_TIMEOUT_MS + 100)).toEqual({
      applied: true,
      sessionActive: false,
      route: "default",
    });
    expect(stopReads).toBe(2);
  });

  test("F-T-039-441: a getAudioOutputs that never answers still ends after 2 s plus 250 ms", async () => {
    const clock = new FakeClock();
    const startMs = clock.now();
    const s = makeSession({ getAudioOutputs: () => new Promise<readonly string[]>(() => undefined) });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    expect(await settleWithClock(clock, bridge.start({ earpieceFirst: true }), AUDIO_CONFIRM_TIMEOUT_MS + AUDIO_FINAL_READ_TIMEOUT_MS + 200)).toEqual({
      applied: false,
      sessionActive: false,
      route: "default",
    });
    expect(clock.now() - startMs).toBe(AUDIO_CONFIRM_TIMEOUT_MS + AUDIO_FINAL_READ_TIMEOUT_MS);
  });

  // F-T-039-481: configureAudio uses up the whole 2 s budget before startAudioSession is called.
  test("F-T-039-481: configureAudio using up the whole budget leaves startAudioSession uncalled, so stop confirms and next call works", async () => {
    const clock = new FakeClock();
    let starts = 0;
    let firstConfigure = true;
    const s = makeSession({
      configureAudio: async () => {
        if (firstConfigure) {
          firstConfigure = false;
          clock.skip(AUDIO_CONFIRM_TIMEOUT_MS + 1);
        }
      },
      startAudioSession: async () => {
        starts += 1;
      },
      getAudioOutputs: async () => (starts > 0 ? ["earpiece"] : []),
    });
    const queue = createAudioQueue(createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer }));

    const a = queue.open({ sessionId: "S1", callId: "call_A", gen: 1 });
    expect(await settleWithClock(clock, queue.start(a))).toEqual({ status: "failed" });
    expect(starts).toBe(0);

    const b = queue.open({ sessionId: "S1", callId: "call_B", gen: 2 });
    expect(await settleWithClock(clock, queue.start(b))).toMatchObject({ status: "done" });
    expect(starts).toBe(1);
  });

  // F-T-039-483 (B05): clearing startDispatched on every start would give a false stopped after an unconfirmed start.
  test("F-T-039-483: an unconfirmed start followed by a failed configureAudio keeps stop unconfirmed", async () => {
    const clock = new FakeClock();
    let failConfigure = false;
    const s = makeSession({
      configureAudio: async () => {
        if (failConfigure) throw new Error("configure");
      },
      getAudioOutputs: async () => [],
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    expect((await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).applied).toBe(false);
    failConfigure = true;
    expect((await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).applied).toBe(false);
    expect((await settleWithClock(clock, bridge.stop())).applied).toBe(false);
  });

  // F-T-039-483 (B03): a confirmed stop clears startDispatched, so a later failed configureAudio + stop confirms.
  test("F-T-039-483: after a confirmed stop, a failed configureAudio and stop confirm and the next start works", async () => {
    const clock = new FakeClock();
    let active = false;
    let failConfigure = false;
    const s = makeSession({
      configureAudio: async () => {
        if (failConfigure) throw new Error("configure");
      },
      startAudioSession: async () => {
        active = true;
      },
      stopAudioSession: async () => {
        active = false;
      },
      getAudioOutputs: async () => (active ? ["earpiece"] : []),
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    expect((await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).applied).toBe(true);
    expect((await settleWithClock(clock, bridge.stop())).applied).toBe(true);
    failConfigure = true;
    expect((await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).applied).toBe(false);
    expect((await settleWithClock(clock, bridge.stop())).applied).toBe(true);
    failConfigure = false;
    expect((await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).applied).toBe(true);
  });

  // F-T-039-483 (B06): pin the 250 ms final-read limit from D-307 (1).
  test("F-T-039-483: AUDIO_FINAL_READ_TIMEOUT_MS is 250 ms", () => {
    expect(AUDIO_FINAL_READ_TIMEOUT_MS).toBe(250);
  });

  // F-T-039-483 (B07): app paused while waiting for the next poll timer.
  test("F-T-039-483: a pause while waiting for the next poll timer still gets one final read", async () => {
    const clock = new FakeClock();
    let filled = false;
    const s = makeSession({
      getAudioOutputs: async () => (filled ? ["earpiece"] : []),
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });

    const starting = bridge.start({ earpieceFirst: true });
    for (let i = 0; i < 40; i += 1) await Promise.resolve();
    expect(clock.pendingTimers()).toBe(1);
    filled = true;
    clock.skip(AUDIO_CONFIRM_TIMEOUT_MS + 500);
    expect((await settleWithClock(clock, starting)).applied).toBe(true);
  });

  // F-T-039-483 (A08): stopAudioSession throwing when nothing was started must NOT confirm stopped.
  test("F-T-039-483: stopAudioSession throwing when nothing was started returns applied: false", async () => {
    const never = async (): Promise<never> => Promise.reject(new Error("bridge"));
    const bridge = createAndroidAudioBridge({
      session: {
        configureAudio: never,
        startAudioSession: never,
        stopAudioSession: never,
        getAudioOutputs: async () => [],
        selectAudioOutput: never,
      },
    });
    expect((await bridge.stop()).applied).toBe(false);
  });

  // F-T-039-461 (D-326): both halves of the 250 ms final-read rule.
  test.each(["start", "stop"] as const)(
    "F-T-039-461 (D-326): %s accepts an answer already present on wake, refuses one after the timer fired",
    async (op) => {
      // Half 1: paused during final read, answer delivered on wake BEFORE the overdue timer fires -> counts.
      const wakeClock = new FakeClock();
      let wakeAnswer!: (outputs: readonly string[]) => void;
      const wakeSession = makeSession({
        getAudioOutputs: jest
          .fn()
          .mockImplementationOnce(() => new Promise<readonly string[]>(() => undefined))
          .mockImplementationOnce(
            () =>
              new Promise<readonly string[]>((resolve) => {
                wakeAnswer = resolve;
              }),
          ),
      });
      const wakeQueue = createAudioQueue(createAndroidAudioBridge({ session: wakeSession.session, now: wakeClock.now, schedule: wakeClock.setTimer }));
      const a = wakeQueue.open({ sessionId: "a", callId: "a", gen: 1 });
      if (op === "stop") {
        const normal = makeSession({ getAudioOutputs: async () => ["earpiece"] });
        const q = createAudioQueue(createAndroidAudioBridge({ session: normal.session, now: wakeClock.now, schedule: wakeClock.setTimer }));
        const l = q.open({ sessionId: "a", callId: "a", gen: 1 });
        expect((await settleWithClock(wakeClock, q.start(l))).status).toBe("done");
        normal.session.getAudioOutputs = jest
          .fn()
          .mockImplementationOnce(() => new Promise<readonly string[]>(() => undefined))
          .mockImplementationOnce(
            () =>
              new Promise<readonly string[]>((resolve) => {
                wakeAnswer = resolve;
              }),
          );
        const pendingStop = q.stop(l);
        for (let i = 0; i < 30; i += 1) await Promise.resolve();
        wakeClock.advance(AUDIO_CONFIRM_TIMEOUT_MS);
        for (let i = 0; i < 30; i += 1) await Promise.resolve();
        wakeClock.skip(1_000);
        wakeAnswer([]);
        for (let i = 0; i < 30; i += 1) await Promise.resolve();
        expect((await pendingStop).status).toBe("done");
      } else {
        const pendingStart = wakeQueue.start(a);
        for (let i = 0; i < 30; i += 1) await Promise.resolve();
        wakeClock.advance(AUDIO_CONFIRM_TIMEOUT_MS);
        for (let i = 0; i < 30; i += 1) await Promise.resolve();
        wakeClock.skip(1_000);
        wakeAnswer(["earpiece"]);
        for (let i = 0; i < 30; i += 1) await Promise.resolve();
        expect((await pendingStart).status).toBe("done");
      }

      // Half 2: running app, timer fires after 250 ms, late answer arrives afterwards -> ignored.
      const lateClock = new FakeClock();
      let lateAnswer!: (outputs: readonly string[]) => void;
      const lateSession = makeSession({ getAudioOutputs: async () => ["earpiece"] });
      const lateQueue = createAudioQueue(createAndroidAudioBridge({ session: lateSession.session, now: lateClock.now, schedule: lateClock.setTimer }));
      const lateLease = lateQueue.open({ sessionId: "b", callId: "b", gen: 1 });
      if (op === "stop") expect((await settleWithClock(lateClock, lateQueue.start(lateLease))).status).toBe("done");
      lateSession.session.getAudioOutputs = jest
        .fn()
        .mockImplementationOnce(() => new Promise<readonly string[]>(() => undefined))
        .mockImplementationOnce(
          () =>
            new Promise<readonly string[]>((resolve) => {
              lateAnswer = resolve;
            }),
        );
      const pendingLate = lateQueue[op](lateLease);
      for (let i = 0; i < 30; i += 1) await Promise.resolve();
      lateClock.advance(AUDIO_CONFIRM_TIMEOUT_MS);
      for (let i = 0; i < 30; i += 1) await Promise.resolve();
      lateClock.advance(AUDIO_FINAL_READ_TIMEOUT_MS);
      for (let i = 0; i < 30; i += 1) await Promise.resolve();
      lateAnswer(op === "start" ? ["earpiece"] : []);
      for (let i = 0; i < 30; i += 1) await Promise.resolve();
      expect((await pendingLate).status).toBe("failed");
    },
  );

  // F-T-039-502: protect the start mark when startAudioSession rejects, hangs, or throws at once.
  test.each([
    ["rejects", () => Promise.reject(new Error("x"))],
    ["never answers", () => new Promise<void>(() => undefined)],
    [
      "throws at once",
      () => {
        throw new Error("x");
      },
    ],
  ])("F-T-039-502: startAudioSession %s, so stop must not say stopped", async (_name, startAudioSession) => {
    const clock = new FakeClock();
    const s = makeSession({
      startAudioSession: startAudioSession as () => Promise<void>,
      getAudioOutputs: async () => [],
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, schedule: clock.setTimer });
    expect((await settleWithClock(clock, bridge.start({ earpieceFirst: true }))).applied).toBe(false);
    expect((await settleWithClock(clock, bridge.stop())).applied).toBe(false);
  });
});
