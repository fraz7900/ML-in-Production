import {
  AUDIO_CONFIRM_TIMEOUT_MS,
  EARPIECE_FIRST_OUTPUTS,
  createAndroidAudioBridge,
  type AndroidAudioSession,
} from "../src/calls/androidAudioBridge";
import { createAudioQueue } from "../src/calls/audioQueue";

/** Fake clock and sleep so tests run deterministically with no real timers or sleeps. */
function makeClock() {
  let time = 0;
  return {
    now: () => time,
    sleep: (ms: number): Promise<void> => {
      time += Math.max(0, ms);
      return Promise.resolve();
    },
    elapsed: () => time,
  };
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
    const clock = makeClock();
    const s = makeSession({
      getAudioOutputs: async () => {
        s.order.push("read");
        return ["earpiece", "speaker"];
      },
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, sleep: clock.sleep });

    const ack = await bridge.start({ earpieceFirst: true });

    expect(ack).toEqual({ applied: true, sessionActive: true, route: "default" });
    expect(s.order).toEqual(["configure", "start", "read"]);
    expect(s.configs).toHaveLength(1);
    expect(s.configs[0]).toMatchObject({ android: { preferredOutputList: [...EARPIECE_FIRST_OUTPUTS] } });
    expect(EARPIECE_FIRST_OUTPUTS.indexOf("earpiece")).toBeLessThan(EARPIECE_FIRST_OUTPUTS.indexOf("speaker"));
  });

  test("start confirms a list that fills late before the 2-second deadline", async () => {
    const clock = makeClock();
    let reads = 0;
    const s = makeSession({
      getAudioOutputs: async () => {
        reads += 1;
        return reads >= 3 ? ["earpiece"] : [];
      },
    });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, sleep: clock.sleep });

    const ack = await bridge.start({ earpieceFirst: true });

    expect(ack).toEqual({ applied: true, sessionActive: true, route: "default" });
    expect(reads).toBe(3);
    expect(clock.elapsed()).toBeLessThan(AUDIO_CONFIRM_TIMEOUT_MS);
  });

  test("start returns applied: false when the output list never fills within 2 seconds", async () => {
    const clock = makeClock();
    const s = makeSession({ getAudioOutputs: async () => [] });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, sleep: clock.sleep });

    const ack = await bridge.start({ earpieceFirst: true });

    expect(ack).toEqual({ applied: false, sessionActive: false, route: "default" });
    expect(clock.elapsed()).toBeGreaterThanOrEqual(AUDIO_CONFIRM_TIMEOUT_MS);
  });

  test("start returns applied: false without leaking error text when getAudioOutputs throws", async () => {
    const clock = makeClock();
    const logSpy = jest.spyOn(console, "log").mockImplementation(() => undefined);
    const warnSpy = jest.spyOn(console, "warn").mockImplementation(() => undefined);
    const errSpy = jest.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const s = makeSession({ getAudioOutputs: async () => Promise.reject(new Error("SECRET_DEVICE_NAME")) });
      const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, sleep: clock.sleep });

      const ack = await bridge.start({ earpieceFirst: true });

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
    const clock = makeClock();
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
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, sleep: clock.sleep });

    expect(await bridge.start({ earpieceFirst: true })).toEqual({ applied: true, sessionActive: true, route: "default" });
    expect(await bridge.stop()).toEqual({ applied: true, sessionActive: false, route: "default" });
  });

  test("stop returns applied: false if the list was never filled after start (empty proves nothing)", async () => {
    const clock = makeClock();
    const s = makeSession({ getAudioOutputs: async () => [] });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, sleep: clock.sleep });

    expect(await bridge.start({ earpieceFirst: true })).toEqual({ applied: false, sessionActive: false, route: "default" });
    expect(await bridge.stop()).toEqual({ applied: false, sessionActive: false, route: "default" });
  });

  test("stop returns applied: false if the list never empties within 2 seconds", async () => {
    const clock = makeClock();
    const s = makeSession({ getAudioOutputs: async () => ["earpiece"] });
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, sleep: clock.sleep });

    expect(await bridge.start({ earpieceFirst: true })).toEqual({ applied: true, sessionActive: true, route: "default" });
    expect(await bridge.stop()).toEqual({ applied: false, sessionActive: true, route: "default" });
    expect(clock.elapsed()).toBeGreaterThanOrEqual(AUDIO_CONFIRM_TIMEOUT_MS);
  });

  test("setRoute asks native for the route and always returns applied: false with last confirmed sessionActive", async () => {
    const clock = makeClock();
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
    const bridge = createAndroidAudioBridge({ session: s.session, now: clock.now, sleep: clock.sleep });

    // Before start: sessionActive must be false.
    expect(await bridge.setRoute("speaker")).toEqual({ applied: false, sessionActive: false, route: "default" });
    expect(s.routes).toEqual(["speaker"]);

    await bridge.start({ earpieceFirst: true });
    expect(await bridge.setRoute("speaker")).toEqual({ applied: false, sessionActive: true, route: "default" });
    expect(await bridge.setRoute("default")).toEqual({ applied: false, sessionActive: true, route: "default" });
    expect(s.routes).toEqual(["speaker", "speaker", "earpiece"]);
  });

  test("stop(A) then start(B): B starts only after A is confirmed stopped", async () => {
    const clock = makeClock();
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
    const queue = createAudioQueue(createAndroidAudioBridge({ session: s.session, now: clock.now, sleep: clock.sleep }));
    const a = queue.open({ sessionId: "S1", callId: "call_A", gen: 1 });
    expect(await queue.start(a)).toMatchObject({ status: "done" });

    const b = queue.open({ sessionId: "S1", callId: "call_B", gen: 2 });
    const stopPromise = queue.stop(a);
    const bStartPromise = queue.start(b);

    expect(await stopPromise).toMatchObject({ status: "done" });
    expect(await bStartPromise).toMatchObject({ status: "done" });
    expect(events).toEqual(["start", "stop", "start"]);
    expect(stopReads).toBe(2);
  });

  test("stop(A) unconfirmed then start(B): B fails closed and never starts", async () => {
    const clock = makeClock();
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
    const queue = createAudioQueue(createAndroidAudioBridge({ session: s.session, now: clock.now, sleep: clock.sleep }));
    const a = queue.open({ sessionId: "S1", callId: "call_A", gen: 1 });
    expect(await queue.start(a)).toMatchObject({ status: "done" });

    const b = queue.open({ sessionId: "S1", callId: "call_B", gen: 2 });
    expect(await queue.stop(a)).toEqual({ status: "failed" });
    expect(await queue.start(b)).toEqual({ status: "failed" });
    expect(events.filter((e) => e === "start")).toHaveLength(1);
  });
});
