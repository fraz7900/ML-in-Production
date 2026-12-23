/**
 * @jest-environment node
 *
 * Fresh Opus round-4 probes for PR #194 at 8cbaaebc: random orders of user mute, server mute and close, with the real
 * SDK and the real native track class. Seeded, so a failure repeats.
 */
import { createAudioQueue } from "../../projects/yaarian/apps/mobile/src/calls/audioQueue";
import { createLiveKitMedia } from "../../projects/yaarian/apps/mobile/src/calls/liveKitMedia";
import { createSdkMediaRoom } from "../../projects/yaarian/apps/mobile/src/calls/sdkMediaRoom";
import { START_MS } from "../../projects/yaarian/apps/mobile/test-support/callFakes";
import { FakeAudioBridge, joinRequest } from "../../projects/yaarian/apps/mobile/test-support/mediaFakes";
import { loadSdk, type SdkHarness } from "../../projects/yaarian/apps/mobile/test-support/sdkRoomHarness";

const sdk = loadSdk();
let n = 0;
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await turn();
};
const ticks = async (count: number): Promise<void> => {
  for (let i = 0; i < count; i += 1) await Promise.resolve();
};
const rng = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

interface Bus {
  emit(event: string, ...args: unknown[]): boolean;
}
const busOf = (h: SdkHarness): Bus => (h.room as unknown as { engine: Bus }).engine;

async function published() {
  const h = sdk.harness();
  const room = createSdkMediaRoom(h.room, { schedule: () => () => undefined });
  const track = h.captureTrack(`r4-${(n += 1)}`);
  const publication = await room.publishAudio(track);
  const [sdkPublication] = h.room.localParticipant.trackPublications.values();
  return { h, room, track, publication, sdkPublication: sdkPublication!, bus: busOf(h) };
}

/** Runs `check` at the moment of every native enable(true) of `id`. */
function onNativeEnable(h: SdkHarness, id: string, check: () => void): () => void {
  const calls = h.native.calls;
  const push = calls.push.bind(calls);
  calls.push = (...items: string[]) => {
    if (items.includes(`enabled:${id}:true`)) check();
    return push(...items);
  };
  return () => {
    calls.push = push;
  };
}

type Op = "mute" | "unmute" | "serverMute" | "serverUnmute" | "close";

test("wrapper: 1500 random orders never open the track against the user or after close, and end in a true state", async () => {
  const bad: string[] = [];
  for (let seed = 1; seed <= 1500; seed += 1) {
    const random = rng(seed);
    const t = await published();
    let wanted = false;
    let closed = false;
    const ops: string[] = [];
    const report = (what: string): void => void bad.push(`${seed}: ${what}: ${ops.join(" ")}`);
    const stopWatch = onNativeEnable(t.h, t.track.id, () => {
      if (wanted || closed) report("native enable");
    });
    for (let i = 0; i < 8; i += 1) {
      const r = random();
      const op: Op = r < 0.27 ? "mute" : r < 0.52 ? "unmute" : r < 0.73 ? "serverMute" : r < 0.97 ? "serverUnmute" : "close";
      const gap = random() < 0.25 ? -1 : Math.floor(random() * 7);
      ops.push(`${op}/${gap}`);
      if (op === "mute" || op === "unmute") {
        wanted = op === "mute";
        void t.publication.setMuted(wanted);
      } else if (op === "close") {
        closed = true;
        void t.room.disconnect();
      } else t.bus.emit("remoteMute", t.sdkPublication.trackSid, op === "serverMute");
      for (let g = 0; g < Math.max(gap, 1); g += 1) {
        if ((wanted || closed) && t.track.enabled) report("js enabled");
        if (gap > 0) await Promise.resolve();
      }
      if (gap === -1) await turn();
    }
    await settle();
    if (closed) {
      if (t.track.live || t.track.enabled || !t.publication.muted) report("closed but not off");
    } else {
      if (wanted && (t.track.enabled || !t.publication.muted)) report("wanted muted, ended open");
      if (t.track.enabled === t.publication.muted) report("view differs from track");
      const told = t.h.log.filter((line) => line.startsWith("engine:mute")).at(-1);
      if (told !== undefined && told !== `engine:mute:${t.publication.muted}`) report(`server told ${told}`);
      wanted = false;
      await t.publication.setMuted(false);
      if (!t.track.enabled || t.publication.muted) report("no way back");
      wanted = true;
      await t.publication.setMuted(true);
      if (t.track.enabled || !t.publication.muted) report("cannot mute");
    }
    stopWatch();
    if (!closed) await t.room.disconnect();
  }
  expect(bad.slice(0, 5)).toEqual([]);
}, 60_000);

test("wrapper: with mute() and unmute() of the SDK rejecting at random, mute is always off at once and a later unmute works", async () => {
  const bad: string[] = [];
  for (let seed = 1; seed <= 500; seed += 1) {
    const random = rng(seed * 7919);
    const t = await published();
    const local = t.sdkPublication.track as unknown as { mute(): Promise<unknown>; unmute(): Promise<unknown> };
    const { mute, unmute } = local;
    let failing = true;
    let userCall = false; // the SDK's own server handler does not catch, so only the app's calls are refused
    const set = (muted: boolean): Promise<void> => {
      userCall = true;
      const done = t.publication.setMuted(muted).catch(() => undefined);
      userCall = false;
      return done;
    };
    let wanted = false;
    const ops: string[] = [];
    local.mute = () => (failing && userCall && random() < 0.5 ? Promise.reject(new Error("mute")) : mute.call(local));
    local.unmute = () => (failing && userCall && random() < 0.5 ? Promise.reject(new Error("unmute")) : unmute.call(local));
    for (let i = 0; i < 6; i += 1) {
      wanted = random() < 0.5;
      const r = random();
      if (r < 0.3) {
        const muted = random() < 0.5;
        ops.push(`server:${muted}`);
        t.bus.emit("remoteMute", t.sdkPublication.trackSid, muted);
        wanted = false;
        await set(false);
      } else {
        ops.push(`user:${wanted}`);
        const done = set(wanted);
        if (wanted && t.track.enabled) bad.push(`${seed} on after mute: ${ops.join(" ")}`);
        if (r < 0.7) await done;
      }
    }
    await settle();
    if (wanted && t.track.enabled) bad.push(`${seed} ended on: ${ops.join(" ")}`);
    failing = false;
    await t.publication.setMuted(false);
    await settle();
    if (!t.track.enabled || t.publication.muted) bad.push(`${seed} no way back: ${ops.join(" ")}`);
    await t.room.disconnect();
  }
  expect(bad.slice(0, 5)).toEqual([]);
}, 60_000);

test("call session: taps and server messages in separate turns never open the track after a mute tap", async () => {
  const bad: string[] = [];
  for (let seed = 1; seed <= 300; seed += 1) {
    const random = rng(seed * 104729);
    const h = sdk.harness();
    const room = createSdkMediaRoom(h.room, { schedule: () => () => undefined });
    const track = h.captureTrack(`r4-s${seed}`);
    const media = createLiveKitMedia({
      sessionId: "S1",
      environment: "test",
      createRoom: () => room,
      audio: createAudioQueue(new FakeAudioBridge([])),
      capture: { requestPermission: () => Promise.resolve("granted"), acquire: () => Promise.resolve(track) },
      captureEnabled: true,
      guard: { isInstalled: () => true, protect: () => undefined },
      sdk: { setLogLevel: () => undefined },
      now: () => START_MS,
    });
    const join = await media.join(joinRequest());
    join.beginCapture();
    await settle();
    const [pub] = h.room.localParticipant.trackPublications.values();
    let wanted = false;
    let released = false;
    const ops: string[] = [];
    const stopWatch = onNativeEnable(h, track.id, () => {
      if (wanted || released) bad.push(`${seed}: ${ops.join(" ")}`);
    });
    for (let i = 0; i < 8; i += 1) {
      const r = random();
      if (r < 0.5) {
        wanted = r < 0.25;
        ops.push(`tap:${wanted}`);
        void join.setMuted(wanted);
        // a server message may land a few microtasks around the tap, a second tap cannot
        await ticks(Math.floor(random() * 5));
        const muted = random() < 0.5;
        ops.push(`server:${muted}`);
        busOf(h).emit("remoteMute", pub!.trackSid, muted);
      } else if (r < 0.95) {
        const muted = r < 0.72;
        ops.push(`server:${muted}`);
        busOf(h).emit("remoteMute", pub!.trackSid, muted);
        await turn(); // a tap is its own event; the same-turn order is in sameturn.probe.test.ts
        if (random() < 0.5) {
          wanted = random() < 0.5;
          ops.push(`tap:${wanted}`);
          void join.setMuted(wanted);
        }
      } else {
        released = true;
        ops.push("release");
        join.release();
        break; // the SDK drops its engine on disconnect, so no server message can follow
      }
      await turn();
    }
    await settle();
    const view = join.state().publication;
    if (wanted && track.enabled) bad.push(`${seed} ended on: ${ops.join(" ")}`);
    if (!released && (view!.trackEnabled === view!.publicationMuted || view!.trackEnabled !== track.enabled)) bad.push(`${seed} view: ${ops.join(" ")}`);
    if (released && (track.live || track.enabled)) bad.push(`${seed} live after release: ${ops.join(" ")}`);
    stopWatch();
    join.release();
    await settle();
  }
  expect(bad.slice(0, 5)).toEqual([]);
}, 60_000);

test("setMuted(false) at every microtask of a server mute, a server unmute and a user mute ends on", async () => {
  const bad: string[] = [];
  for (const before of ["server mute", "server unmute after server mute", "user mute", "user mute then server unmute"]) {
    for (let at = 0; at < 20; at += 1) {
      const t = await published();
      const sid = t.sdkPublication.trackSid;
      if (before === "server unmute after server mute") {
        t.bus.emit("remoteMute", sid, true);
        await settle();
        t.bus.emit("remoteMute", sid, false);
      } else if (before === "server mute") t.bus.emit("remoteMute", sid, true);
      else {
        void t.publication.setMuted(true);
        if (before === "user mute then server unmute") t.bus.emit("remoteMute", sid, false);
      }
      await ticks(at);
      await t.publication.setMuted(false);
      await settle();
      if (!t.track.enabled || t.publication.muted) bad.push(`${before} at ${at}`);
      if (t.h.log.filter((line) => line.startsWith("engine:mute")).at(-1) === "engine:mute:true") bad.push(`${before} at ${at}: server told muted`);
      await t.room.disconnect();
    }
  }
  expect(bad).toEqual([]);
});

test("a user unmute after a mute the SDK refused also tells the other side nothing false", async () => {
  const t = await published();
  const local = t.sdkPublication.track as unknown as { mute(): Promise<unknown> };
  const real = local.mute;
  local.mute = () => Promise.reject(new Error("no"));
  await t.publication.setMuted(true).catch(() => undefined);
  console.log("after a refused mute:", { enabled: t.track.enabled, muted: t.publication.muted, told: t.h.log.filter((l) => l.startsWith("engine:mute")) });
  expect(t.track.enabled).toBe(false);
  local.mute = real;
  await t.publication.setMuted(true);
  expect([t.track.enabled, t.publication.muted]).toEqual([false, true]);
  await t.publication.setMuted(false);
  expect([t.track.enabled, t.publication.muted]).toEqual([true, false]);
  await t.room.disconnect();
});
