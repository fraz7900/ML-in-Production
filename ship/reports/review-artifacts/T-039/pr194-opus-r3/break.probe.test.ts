/**
 * @jest-environment node
 *
 * Fresh Opus round-3 probes for PR #194 at 1ea078a8. Each test states the safe outcome.
 */
import { createAudioQueue } from "../../projects/yaarian/apps/mobile/src/calls/audioQueue";
import { createLiveKitMedia } from "../../projects/yaarian/apps/mobile/src/calls/liveKitMedia";
import { createSdkMediaRoom } from "../../projects/yaarian/apps/mobile/src/calls/sdkMediaRoom";
import { START_MS } from "../../projects/yaarian/apps/mobile/test-support/callFakes";
import { FakeAudioBridge, joinRequest } from "../../projects/yaarian/apps/mobile/test-support/mediaFakes";
import { loadSdk, type HarnessTrack, type SdkHarness } from "../../projects/yaarian/apps/mobile/test-support/sdkRoomHarness";

const sdk = loadSdk();
let n = 0;
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
};
const microtasks = async (count: number): Promise<void> => {
  for (let i = 0; i < count; i += 1) await Promise.resolve();
};

interface EngineBus {
  emit(event: string, ...args: unknown[]): boolean;
  listenerCount(event: string): number;
}
const engineOf = (h: SdkHarness): EngineBus => (h.room as unknown as { engine: EngineBus }).engine;

function manualTimer() {
  const state = { fire: null as (() => void) | null, delay: 0, cancelled: 0 };
  return {
    state,
    schedule: (run: () => void, delayMs: number) => {
      state.fire = run;
      state.delay = delayMs;
      return () => {
        state.cancelled += 1;
      };
    },
  };
}

function setup() {
  const h = sdk.harness();
  const timer = manualTimer();
  const wrapper = createSdkMediaRoom(h.room, { schedule: timer.schedule });
  const track = h.captureTrack(`probe${(n += 1)}`);
  return { h, timer, wrapper, track };
}

async function published() {
  const t = setup();
  const publication = await t.wrapper.publishAudio(t.track);
  const sid = [...t.h.room.localParticipant.trackPublications.keys()][0] as string;
  return { ...t, publication, sid, bus: engineOf(t.h) };
}

const opened = (h: SdkHarness, from: number, track: HarnessTrack): boolean => h.native.calls.slice(from).includes(`enabled:${track.id}:true`);

async function joined(track: (h: SdkHarness) => HarnessTrack) {
  const h = sdk.harness();
  const timer = manualTimer();
  const wrapper = createSdkMediaRoom(h.room, { schedule: timer.schedule });
  const owned = track(h);
  const media = createLiveKitMedia({
    sessionId: "S1",
    environment: "test",
    createRoom: () => wrapper,
    audio: createAudioQueue(new FakeAudioBridge([])),
    capture: { requestPermission: () => Promise.resolve("granted"), acquire: () => Promise.resolve(owned) },
    captureEnabled: true,
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined },
    now: () => START_MS,
  });
  const join = await media.join(joinRequest());
  return { h, timer, wrapper, join, track: owned };
}

describe("server unmute", () => {
  test("after a finished user mute, in later turns, never opens the track", async () => {
    const t = await published();
    await t.publication.setMuted(true);
    const from = t.h.native.calls.length;
    for (let i = 0; i < 5; i += 1) {
      t.bus.emit("remoteMute", t.sid, false);
      t.bus.emit("remoteMute", t.sid, true);
      t.bus.emit("remoteMute", t.sid, false);
      await microtasks(i);
    }
    await settle();
    expect(opened(t.h, from, t.track)).toBe(false);
    expect(t.publication.muted).toBe(true);
  });

  test("at every microtask of the turn in which the publish resolves, with the user muting at once", async () => {
    const bad: number[] = [];
    for (let at = 0; at < 40; at += 1) {
      const t = setup();
      const gate = t.h.hold("negotiate");
      let from = -1;
      const done = t.wrapper.publishAudio(t.track).then((publication) => {
        from = t.h.native.calls.length;
        return publication.setMuted(true);
      });
      await settle();
      gate.resolve();
      await microtasks(at);
      engineOf(t.h).emit("remoteMute", "TR_1", false);
      await done;
      await settle();
      if (from < 0 || opened(t.h, from, t.track) || t.track.enabled) bad.push(at);
    }
    expect(bad).toEqual([]);
  });

  test("same turn: server mute earlier, then server unmute and the user's mute in one turn", async () => {
    const t = await published();
    t.bus.emit("remoteMute", t.sid, true);
    await settle();
    const from = t.h.native.calls.length;
    t.bus.emit("remoteMute", t.sid, false);
    await t.publication.setMuted(true);
    await settle();
    expect(t.publication.muted).toBe(true);
    expect(t.track.enabled).toBe(false);
    expect(opened(t.h, from, t.track)).toBe(false);
  });

  test("same turn: an allowed server unmute followed by a disconnect whose stop throws", async () => {
    const t = await published();
    t.bus.emit("remoteMute", t.sid, true);
    await settle();
    const stop = t.track.stop;
    t.track.stop = () => {
      throw new Error("native");
    };
    const from = t.h.native.calls.length;
    t.bus.emit("remoteMute", t.sid, false);
    void t.wrapper.disconnect();
    await microtasks(6);
    const openedAfterClose = opened(t.h, from, t.track);
    await settle();
    t.track.stop = stop;
    expect({ openedAfterClose, closed: t.h.closed() }).toEqual({ openedAfterClose: false, closed: true });
  });

  test("while closed and the SDK disconnect never answers, nothing opens", async () => {
    const t = await published();
    await t.publication.setMuted(true);
    t.h.room.disconnect = () => new Promise(() => undefined);
    void t.wrapper.disconnect();
    const from = t.h.native.calls.length;
    t.bus.emit("remoteMute", t.sid, false);
    await t.publication.setMuted(false);
    await settle();
    expect(opened(t.h, from, t.track)).toBe(false);
  });
});

describe("quick mute and unmute", () => {
  test("wrapper: unmute then mute in one turn ends muted", async () => {
    const t = await published();
    await t.publication.setMuted(true);
    await Promise.all([t.publication.setMuted(false), t.publication.setMuted(true)]);
    await settle();
    expect([t.publication.muted, t.track.enabled]).toEqual([true, false]);
  });

  test("wrapper: mute then unmute in one turn ends open, and the server is told the last state", async () => {
    const t = await published();
    await Promise.all([t.publication.setMuted(true), t.publication.setMuted(false)]);
    await settle();
    expect([t.publication.muted, t.track.enabled]).toEqual([false, true]);
    expect(t.h.log.filter((line) => line.startsWith("engine:mute")).at(-1)).toBe("engine:mute:false");
  });

  test("call session: a burst of taps ends in the last state", async () => {
    const t = await joined((h) => h.captureTrack(`burst${(n += 1)}`));
    t.join.beginCapture();
    await settle();
    for (const muted of [true, false, true, false, true]) void t.join.setMuted(muted);
    await settle();
    expect(t.track.enabled).toBe(false);
    expect(t.join.state().publication?.publicationMuted).toBe(true);
    t.join.release();
    await settle();
  });
});

describe("the 8-second limit", () => {
  test("a publish that succeeds just before it is kept, and firing the old timer changes nothing", async () => {
    const t = setup();
    const gate = t.h.hold("negotiate");
    const result = t.wrapper.publishAudio(t.track);
    await settle();
    gate.resolve();
    const publication = await result;
    expect(t.timer.state.cancelled).toBe(1);
    t.timer.state.fire?.();
    await settle();
    expect([t.track.live, t.h.closed(), publication.muted]).toEqual([true, false, false]);
  });

  test("the timer firing at any microtask of the resolving turn gives a kept call or a full shutdown, never a mix", async () => {
    const seen = new Set<string>();
    for (let at = 0; at < 40; at += 1) {
      const t = setup();
      const gate = t.h.hold("negotiate");
      const result = t.wrapper.publishAudio(t.track).then(
        () => "kept",
        (error: Error) => error.message,
      );
      await settle();
      gate.resolve();
      await microtasks(at);
      t.timer.state.fire?.();
      const outcome = await result;
      await settle();
      seen.add(`${outcome} live=${t.track.live} closed=${t.h.closed()} pubs=${t.h.room.localParticipant.trackPublications.size}`);
    }
    for (const line of seen) expect(["kept live=true closed=false pubs=1", "publish_failed live=false closed=true pubs=0", "publish_revoked live=false closed=true pubs=0"]).toContain(line);
    expect(seen.size).toBeGreaterThan(1);
  });

  test.each(["stop", "disconnect"])("expiry when %s throws, then a late success, still closes and publishes nothing", async (what) => {
    const t = setup();
    const gate = t.h.hold("negotiate");
    const result = t.wrapper.publishAudio(t.track);
    await settle();
    const disconnect = t.h.room.disconnect;
    if (what === "stop") {
      t.track.stop = () => {
        throw new Error("native");
      };
    } else {
      t.h.room.disconnect = () => {
        throw new Error("native");
      };
    }
    t.timer.state.fire?.();
    await expect(result).rejects.toThrow("publish_failed");
    t.h.room.disconnect = disconnect;
    gate.resolve();
    await settle();
    expect(t.h.closed()).toBe(true);
    expect(t.h.room.localParticipant.trackPublications.size).toBe(0);
    if (what === "disconnect") expect(t.track.live).toBe(false);
  });

  test("the timer after a call that ended during the publish does not reach a second call", async () => {
    const a = setup();
    a.h.hold("negotiate");
    const first = a.wrapper.publishAudio(a.track).catch((error: Error) => error.message);
    await settle();
    await a.wrapper.disconnect();
    const b = await published();
    a.timer.state.fire?.();
    await first;
    await settle();
    expect([b.track.live, b.h.closed(), b.publication.muted]).toEqual([true, false, false]);
  });

  test("the call session reports a lost room on expiry", async () => {
    const t = await joined((h) => h.captureTrack(`expiry${(n += 1)}`));
    t.h.hold("addTrack");
    t.join.beginCapture();
    await settle();
    t.timer.state.fire?.();
    await settle();
    expect(t.join.state().roomConnected).toBe(false);
    expect([t.track.live, t.h.closed()]).toEqual([false, true]);
  });
});

describe("server unpublish during the publish", () => {
  test.each(["TR_1", "TR_other"])("%s while ours is pending stops, then disconnects", async (sid) => {
    const t = setup();
    const gate = t.h.hold("negotiate");
    const result = t.wrapper.publishAudio(t.track).catch((error: Error) => error.message);
    await settle();
    engineOf(t.h).emit("localTrackUnpublished", { trackSid: sid });
    expect(t.track.live).toBe(false);
    gate.resolve();
    expect(await result).toBe("publish_revoked");
    await settle();
    expect(t.h.closed()).toBe(true);
    expect(t.h.log.indexOf(`track:stop:${t.track.id}`)).toBeLessThan(t.h.log.indexOf("room:disconnect"));
  });

  test("at every microtask of the resolving turn the track ends up stopped", async () => {
    const bad: number[] = [];
    for (let at = 0; at < 40; at += 1) {
      const t = setup();
      const gate = t.h.hold("negotiate");
      const result = t.wrapper.publishAudio(t.track).catch(() => null);
      await settle();
      gate.resolve();
      await microtasks(at);
      engineOf(t.h).emit("localTrackUnpublished", { trackSid: "TR_1" });
      await result;
      await settle();
      if (t.track.live) bad.push(at);
    }
    expect(bad).toEqual([]);
  });
});

describe("listeners and later calls", () => {
  test("the engine and local track listeners do not grow, and the room listeners left are only our own", async () => {
    const h = sdk.harness();
    const bus = engineOf(h);
    const events = ["disconnected", "connectionStateChanged", "localTrackUnpublished", "localTrackPublished"];
    const before = events.map((event) => h.room.listenerCount(event));
    const engineBefore = bus.listenerCount("localTrackUnpublished");
    const wrapper = createSdkMediaRoom(h.room);
    const publication = await wrapper.publishAudio(h.captureTrack(`listen${(n += 1)}`));
    publication.onChange(() => undefined)();
    expect(bus.listenerCount("localTrackUnpublished")).toBe(engineBefore);
    await wrapper.disconnect();
    const after = events.map((event) => h.room.listenerCount(event));
    expect(after.map((count, i) => count - (before[i] as number))).toEqual([1, 1, 1, 0]);
    expect(bus.listenerCount("localTrackUnpublished")).toBe(0);
  });

  test("a second call with a new track works right after a failed first one", async () => {
    const a = setup();
    a.h.hold("addTrack").reject(new Error("no"));
    await expect(a.wrapper.publishAudio(a.track)).rejects.toThrow("publish_failed");
    const b = await published();
    expect([b.track.live, b.publication.muted]).toEqual([true, false]);
  });

  test("a refused duplicate leaves the owner's track running", async () => {
    const a = await published();
    const b = sdk.harness();
    await expect(createSdkMediaRoom(b.room).publishAudio(a.track)).rejects.toThrow("capture_unavailable");
    expect([a.track.live, a.track.enabled, a.publication.muted]).toEqual([true, true, false]);
  });

  test("a room refused before the claim (not connected) does not block that track object later", async () => {
    const a = setup();
    a.h.room.setAndEmitConnectionState("signalReconnecting");
    await expect(a.wrapper.publishAudio(a.track)).rejects.toThrow("capture_unavailable");
    expect(a.track.live).toBe(false);
  });

  test("the call session publishes once, however often capture is asked for", async () => {
    const t = await joined((h) => h.captureTrack(`once${(n += 1)}`));
    t.join.beginCapture();
    t.join.beginCapture();
    await settle();
    t.join.beginCapture();
    await settle();
    expect(t.h.reached("addTrack")).toBe(1);
    t.join.release();
    await settle();
  });
});
