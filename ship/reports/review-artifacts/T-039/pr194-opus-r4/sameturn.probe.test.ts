/**
 * @jest-environment node
 *
 * Fresh Opus round-4 probe for PR #194 at 8cbaaebc, F-T-039-401. The call session queues a mute tap, so the wrapper
 * learns of it a few microtasks later. The first test states the safe outcome and FAILS at the head; the others pass.
 */
import { createAudioQueue } from "../../projects/yaarian/apps/mobile/src/calls/audioQueue";
import { createLiveKitMedia } from "../../projects/yaarian/apps/mobile/src/calls/liveKitMedia";
import { createSdkMediaRoom } from "../../projects/yaarian/apps/mobile/src/calls/sdkMediaRoom";
import { START_MS } from "../../projects/yaarian/apps/mobile/test-support/callFakes";
import { FakeAudioBridge, joinRequest } from "../../projects/yaarian/apps/mobile/test-support/mediaFakes";
import { loadSdk } from "../../projects/yaarian/apps/mobile/test-support/sdkRoomHarness";

const sdk = loadSdk();
let n = 0;
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const settle = async (): Promise<void> => {
  for (let i = 0; i < 6; i += 1) await turn();
};

async function serverMutedCall() {
  const h = sdk.harness();
  const room = createSdkMediaRoom(h.room, { schedule: () => () => undefined });
  const track = h.captureTrack(`r4t-${(n += 1)}`);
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
  const bus = (h.room as unknown as { engine: { emit(event: string, ...args: unknown[]): boolean } }).engine;
  const server = (muted: boolean): void => void bus.emit("remoteMute", pub!.trackSid, muted);
  server(true);
  await settle();
  return { h, room, track, join, pub: pub!, server };
}

/** Native calls made after the tap, for a tap `gap` microtasks (or one turn) after the server's unmute. */
async function tapAfterServerUnmute(gap: number | "turn") {
  const t = await serverMutedCall();
  t.server(false);
  if (gap === "turn") await turn();
  else for (let i = 0; i < gap; i += 1) await Promise.resolve();
  const from = t.h.native.calls.length;
  void t.join.setMuted(true);
  await settle();
  const after = t.h.native.calls.slice(from);
  const result = { after, enabled: t.track.enabled, muted: t.join.state().publication!.publicationMuted };
  t.join.release();
  await settle();
  return result;
}

test("F-T-039-401: a tap in the same turn as an earlier server unmute never opens the track", async () => {
  const opened: string[] = [];
  for (let gap = 0; gap < 12; gap += 1) {
    const result = await tapAfterServerUnmute(gap);
    expect([result.enabled, result.muted]).toEqual([false, true]);
    if (result.after.some((call) => call.endsWith(":true"))) opened.push(`${gap}: ${result.after.map((call) => call.split(":").at(-1)).join(",")}`);
  }
  expect(opened).toEqual([]);
});

test("a tap in the next turn never opens the track", async () => {
  const result = await tapAfterServerUnmute("turn");
  expect(result.after.filter((call) => call.endsWith(":true"))).toEqual([]);
  expect([result.enabled, result.muted]).toEqual([false, true]);
});

test("without our `unmuted` listener the microphone and the reported state still end right in 1200 orders", async () => {
  const bad: string[] = [];
  let seed = 11;
  const random = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  for (let run = 0; run < 1200; run += 1) {
    const h = sdk.harness();
    const room = createSdkMediaRoom(h.room, { schedule: () => () => undefined });
    const track = h.captureTrack(`r4n-${run}`);
    const publication = await room.publishAudio(track);
    const [pub] = h.room.localParticipant.trackPublications.values();
    const local = pub!.track as unknown as { listeners(event: string): (() => void)[]; off(event: string, handler: () => void): void };
    const handlers = local.listeners("unmuted");
    const ours = handlers.filter((handler) => handler.toString().includes("setEnabled(false)")); // the others are the SDK's
    expect(ours).toHaveLength(1);
    local.off("unmuted", ours[0]!);
    let wanted = false;
    const ops: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      const muted = random() < 0.5;
      if (random() < 0.5) {
        wanted = muted;
        ops.push(`user:${muted}`);
        void publication.setMuted(muted);
      } else {
        ops.push(`server:${muted}`);
        (h.room as unknown as { engine: { emit(event: string, ...args: unknown[]): boolean } }).engine.emit("remoteMute", pub!.trackSid, muted);
      }
      for (let g = Math.floor(random() * 6); g > 0; g -= 1) await Promise.resolve();
    }
    await settle();
    if ((wanted && track.enabled) || track.enabled === publication.muted) bad.push(`${run}: ${ops.join(" ")}`);
    await room.disconnect();
  }
  expect(bad.slice(0, 5)).toEqual([]);
}, 60_000);
