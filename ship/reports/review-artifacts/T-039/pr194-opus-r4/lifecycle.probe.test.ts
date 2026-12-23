/**
 * @jest-environment node
 *
 * Fresh Opus round-4 probes for PR #194 at 8cbaaebc: result codes in every order, set-up errors, and what the SDK and
 * the native library do with the gated track object.
 */
import { createSdkMediaRoom } from "../../projects/yaarian/apps/mobile/src/calls/sdkMediaRoom";
import { loadSdk, type SdkHarness } from "../../projects/yaarian/apps/mobile/test-support/sdkRoomHarness";

const sdk = loadSdk();
let n = 0;
const turn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));
const settle = async (): Promise<void> => {
  for (let i = 0; i < 8; i += 1) await turn();
};
const ticks = async (count: number): Promise<void> => {
  for (let i = 0; i < count; i += 1) await Promise.resolve();
};
interface Bus {
  emit(event: string, ...args: unknown[]): boolean;
  listenerCount(event: string): number;
}
const busOf = (h: SdkHarness): Bus => (h.room as unknown as { engine: Bus }).engine;

function setup() {
  const h = sdk.harness();
  let run: (() => void) | undefined;
  let cancelled = 0;
  const room = createSdkMediaRoom(h.room, {
    schedule: (fn) => {
      run = fn;
      return () => void (cancelled += 1);
    },
  });
  const track = h.captureTrack(`r4l-${(n += 1)}`);
  return { h, room, track, bus: busOf(h), fire: () => run?.(), cancelled: () => cancelled };
}

const permutations = <T>(items: readonly T[]): T[][] => (items.length === 0 ? [[]] : items.flatMap((item, i) => permutations([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest])));

test("every order of revoke, timer, SDK rejection or success, and close gives the right code and a full shutdown", async () => {
  const bad: string[] = [];
  const seen = new Map<string, string>();
  const sets = (["reject", "resolve"] as const).flatMap((end) =>
    [["revoke"], ["timer"], ["close"], ["revoke", "timer"], ["revoke", "close"], ["timer", "close"], ["revoke", "timer", "close"]].flatMap((extra) => permutations([...extra, end])),
  );
  for (const step of ["negotiate", "addTrack"] as const) {
    for (const order of sets) {
      for (const gap of [0, 1, 3, -1]) {
        const t = setup();
        const listeners = t.bus.listenerCount("localTrackUnpublished");
        const gate = t.h.hold(step);
        let result: string | undefined;
        const done = t.room.publishAudio(t.track).then(
          () => void (result = "published"),
          (error: Error) => void (result = error.message),
        );
        await settle();
        let pendingFirst: string | undefined;
        for (const event of order) {
          if (pendingFirst === undefined) pendingFirst = event;
          if (event === "revoke") t.bus.emit("localTrackUnpublished", { trackSid: "TR_1" });
          if (event === "timer" && t.cancelled() === 0) t.fire();
          if (event === "close") void t.room.disconnect();
          if (event === "reject") gate.reject(new Error("wss://secret?access_token=x"));
          if (event === "resolve") gate.resolve();
          if (gap === -1) await turn();
          else await ticks(gap);
        }
        await done;
        await settle();
        const name = `${step} ${order.join(">")} gap ${gap}`;
        seen.set(name, result!);
        // whichever of revoke and timer comes first decides, when it came before the SDK's own answer
        const decisive = order.find((event) => event !== "close");
        // after a close nobody waits for the code: only "not published" matters
        const expected = pendingFirst === "close" ? ["publish_failed", "publish_revoked"] : decisive === "revoke" ? ["publish_revoked"] : decisive === "timer" ? ["publish_failed"] : ["publish_failed", "publish_revoked", "published"];
        if (!expected.includes(result!)) bad.push(`${name}: ${result}`);
        const published = result === "published";
        if (published && pendingFirst !== "resolve") bad.push(`${name}: published after ${pendingFirst}`);
        // a revoke after the publish is done stops the track and leaves the room open, as before this pass
        if (published && order.includes("revoke") && t.track.live) bad.push(`${name}: live after a later revoke`);
        if (t.track.live || t.track.enabled || !t.h.closed()) {
          if (!published) bad.push(`${name}: live=${t.track.live} enabled=${t.track.enabled} closed=${t.h.closed()} ${result}`);
        }
        if (!published && t.h.room.localParticipant.trackPublications.size > 0) bad.push(`${name}: publication left`);
        // disconnect removes the SDK's own listeners, so only more than before is a leak of ours
        if (t.bus.listenerCount("localTrackUnpublished") > listeners) bad.push(`${name}: listener left`);
        if (t.cancelled() !== 1) bad.push(`${name}: timer cancelled ${t.cancelled()}`);
        await t.room.disconnect();
      }
    }
  }
  const codes: Record<string, number> = {};
  for (const code of seen.values()) codes[code] = (codes[code] ?? 0) + 1;
  console.log(seen.size, "orders", codes);
  expect(bad).toEqual([]);
}, 60_000);

test.each(["gate", "schedule"])("a throw from %s during set-up shuts down and gives publish_failed", async (what) => {
  const h = sdk.harness();
  const room = createSdkMediaRoom(h.room, {
    schedule: () => {
      if (what === "schedule") throw new Error("detail");
      return () => undefined;
    },
  });
  const track = h.captureTrack(`r4l-${(n += 1)}`);
  if (what === "gate") Object.defineProperty(track.raw, "enabled", { configurable: false, get: () => true, set: () => undefined });
  const bus = busOf(h);
  const before = bus.listenerCount("localTrackUnpublished");
  await expect(room.publishAudio(track)).rejects.toThrow("publish_failed");
  await settle();
  expect({ live: track.live, closed: h.closed(), left: h.room.localParticipant.trackPublications.size, extra: bus.listenerCount("localTrackUnpublished") > before }).toEqual({ live: false, closed: true, left: 0, extra: false });
});

interface Internals {
  _mediaStreamTrack: unknown;
  sender: unknown;
  handleAppVisibilityChanged(): Promise<void>;
  reacquireTrack: boolean;
}

test("the SDK keeps this one raw object through republish, native end, app visibility, device change, mute and pause", async () => {
  const media = { getUserMedia: jest.fn(() => Promise.reject(new Error("no"))), enumerateDevices: jest.fn(() => Promise.resolve([{ kind: "audioinput", deviceId: "other", label: "x", groupId: "g" }])) };
  const nav = globalThis.navigator as unknown as Record<string, unknown>;
  Object.defineProperty(nav, "mediaDevices", { value: media, configurable: true });
  const t = setup();
  const publication = await t.room.publishAudio(t.track);
  const pub = [...t.h.room.localParticipant.trackPublications.values()][0]!;
  const local = pub.track as unknown as Internals;
  const same = (): boolean => local._mediaStreamTrack === t.track.raw && Object.getOwnPropertyDescriptor(t.track.raw, "enabled") !== undefined;
  const steps: Record<string, boolean> = { publish: same() };
  const participant = t.h.room.localParticipant as unknown as { republishAllTracks(): Promise<void> };
  await publication.setMuted(true);
  await publication.setMuted(false);
  steps["mute"] = same();
  await pub.track.pauseUpstream();
  await (pub.track as unknown as { resumeUpstream(): Promise<void> }).resumeUpstream();
  steps["pause"] = same();
  await (t.h.room as unknown as { handleDeviceChange(): Promise<void> }).handleDeviceChange();
  steps["device change"] = same();
  (globalThis as unknown as Record<string, unknown>)["document"] = { visibilityState: "visible" };
  local.reacquireTrack = true;
  await local.handleAppVisibilityChanged();
  delete (globalThis as unknown as Record<string, unknown>)["document"];
  steps["visibility"] = same();
  expect(t.track.live && t.track.enabled).toBe(true);
  t.track.raw.dispatchEvent({ type: "ended" });
  await settle();
  steps["native ended mutes"] = same() && publication.muted && !t.track.enabled;
  await participant.republishAllTracks();
  // our own unpublish listener stops the track here, as before this pass; the app ends the call on any reconnect anyway
  steps["republish"] = same() && !t.track.live && !t.track.enabled;
  console.log(steps, "getUserMedia calls", media.getUserMedia.mock.calls.length);
  expect(Object.values(steps).every(Boolean)).toBe(true);
  expect(media.getUserMedia).not.toHaveBeenCalled();
  await t.room.disconnect();
});

test("only an explicit device switch, which the app never calls, would replace the object", async () => {
  const other = sdk.harness().rawTrack("other");
  const media = { getUserMedia: jest.fn(() => Promise.resolve({ getTracks: () => [other] })), enumerateDevices: jest.fn(() => Promise.resolve([])) };
  Object.defineProperty(globalThis.navigator, "mediaDevices", { value: media, configurable: true });
  const t = setup();
  await t.room.publishAudio(t.track);
  const pub = [...t.h.room.localParticipant.trackPublications.values()][0]!;
  await (t.h.room as unknown as { switchActiveDevice(kind: string, id: string): Promise<unknown> }).switchActiveDevice("audioinput", "other").catch(() => undefined);
  const replaced = (pub.track as unknown as Internals)._mediaStreamTrack !== t.track.raw;
  console.log("switchActiveDevice on an app-supplied track replaces it:", replaced);
  expect(replaced).toBe(true);
  await t.room.disconnect();
});

test("the gated object still behaves as the native class expects: stop, release, second write, prototype untouched", async () => {
  const t = setup();
  const publication = await t.room.publishAudio(t.track);
  const id = t.track.id;
  const from = t.h.native.calls.length;
  t.track.raw.enabled = true; // same value: no native call
  await publication.setMuted(true);
  t.track.raw.enabled = true; // refused
  expect(t.track.raw.enabled).toBe(false);
  t.track.raw.stop();
  t.track.raw.stop();
  expect(t.track.raw.readyState).toBe("ended");
  expect(t.h.native.calls.slice(from)).toEqual([`enabled:${id}:false`, `release:${id}`, `release:${id}`]);
  const other = t.h.rawTrack("untouched");
  other.enabled = false;
  other.enabled = true;
  expect(other.enabled).toBe(true);
  expect(Object.keys(t.track.raw)).not.toContain("enabled");
  await t.room.disconnect();

  const live = setup();
  await live.room.publishAudio(live.track);
  const start = live.h.native.calls.length;
  live.track.raw.stop(); // stop() writes `enabled = false` through the gate
  expect(live.h.native.calls.slice(start)).toEqual([`enabled:${live.track.id}:false`, `release:${live.track.id}`]);
  await live.room.disconnect();
});

test("a close during the publish: the SDK's own late `enabled = true` is refused", async () => {
  const t = setup();
  t.track.stop = () => {
    throw new Error("native"); // the worst case: only the gate and the closed connection are left
  };
  const pending = t.room.publishAudio(t.track).catch((error: Error) => error.message);
  t.track.raw.enabled = false;
  const from = t.h.native.calls.length;
  void t.room.disconnect();
  await pending;
  await settle();
  expect(t.h.native.calls.slice(from).filter((call) => call.endsWith(`${t.track.id}:true`))).toEqual([]);
  expect(t.h.closed()).toBe(true);
});
