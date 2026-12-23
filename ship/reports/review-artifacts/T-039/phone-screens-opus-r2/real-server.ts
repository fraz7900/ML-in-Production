/**
 * Review run: two "phones" with the app's own ApiClient, event socket, call runtime, `pairPhones` and `createCallPanel`
 * against a REAL backend (own database, dropped at the end) with a 4-second ring. Only sound, microphone and room are fakes.
 */
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { ApiClient } from "../../projects/yaarian/apps/mobile/src/api/client";
import { PATHS } from "../../projects/yaarian/apps/mobile/src/api/endpoints";
import { createAudioQueue } from "../../projects/yaarian/apps/mobile/src/calls/audioQueue";
import { callRuntimeFor } from "../../projects/yaarian/apps/mobile/src/calls/callScope";
import { refreshOnSocketStatus } from "../../projects/yaarian/apps/mobile/src/calls/refreshTriggers";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { connectEvents } from "../../projects/yaarian/apps/mobile/src/events/eventSocket";
import { eventsUrl } from "../../projects/yaarian/apps/mobile/src/events/serverEvents";
import { SessionScope } from "../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { createCallPanel } from "../../projects/yaarian/apps/mobile/dev/callPanel";
import { pairPhones } from "../../projects/yaarian/apps/mobile/dev/pairing";
import { FakeAudioBridge, FakeCapture, FakeRoom } from "../../projects/yaarian/apps/mobile/test-support/mediaFakes";
import { withBackend } from "../../projects/yaarian/scripts/e2e-backend";

(globalThis as { __DEV__?: boolean }).__DEV__ = true;

const say = (label: string, value: unknown) => console.log(`${label}: ${JSON.stringify(value)}`);

async function phone(base: URL, handle: string) {
  const root = new ApiClient({ baseUrl: base.origin, getToken: () => null });
  const account = await root.register({ installId: randomUUID(), clientVersion: "1.0.0", handle, declaredAdult: true, acceptedTermsVersion: "2026-12-16" });
  const api = root.forSession(account.sessionToken);
  const scope = new SessionScope({ api, bus: new EventBus() });
  const log: string[] = [];
  const mic = new FakeCapture(log);
  const rooms: FakeRoom[] = [];
  const native = {
    audio: createAudioQueue(new FakeAudioBridge(log)),
    capture: mic,
    createRoom: () => {
      const room = new FakeRoom(log);
      rooms.push(room);
      return room;
    },
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined },
  };
  const runtime = callRuntimeFor(scope, { selfId: account.accountId, environment: "test", native: native as never, acceptEnabled: true, captureEnabled: true })!;
  const stopSocket = connectEvents({
    url: eventsUrl(base.origin.replace("http", "ws"), PATHS.events),
    token: account.sessionToken,
    onEvent: (event) => scope.bus.publish(event),
    onStatus: (status) => refreshOnSocketStatus(runtime, status),
  });
  const paired = pairPhones({ api, me: account.accountId, requestMicrophone: async () => "granted", pollMs: 500, stepLimitMs: 30_000 });
  return { account, api, mic, rooms, runtime, controller: runtime.controller, paired, stopSocket };
}

type Phone = Awaited<ReturnType<typeof phone>>;
const seen = (phones: readonly [Phone, Phone], panels: readonly [ReturnType<typeof createCallPanel>, ReturnType<typeof createCallPanel>]) =>
  phones.map((item, index) => {
    const { phase, endedReason, connected, overlay } = item.controller.snapshot();
    const { canCall, refused } = panels[index]!.getSnapshot();
    return { phase, endedReason, connected, overlay, canCall, refused, live: item.mic.tracks.filter((track) => track.live).length };
  });

async function until(check: () => boolean, ms: number): Promise<number> {
  const start = performance.now();
  while (!check() && performance.now() - start < ms) await delay(20);
  return Math.round(performance.now() - start);
}

const main = () => withBackend(async (base) => {
  const phones = (await Promise.all([phone(base, "TesterAlpha"), phone(base, "TesterBravo")])) as [Phone, Phone];
  const results = await Promise.all(phones.map((item) => item.paired));
  say("paired", results.map((result) => result.ok));
  const panels = results.map((result, index) =>
    createCallPanel({ api: phones[index]!.api, runtime: phones[index]!.runtime, friendship: result.ok ? result.friendship : null }),
  ) as unknown as [ReturnType<typeof createCallPanel>, ReturnType<typeof createCallPanel>];
  const stops = panels.map((panel) => panel.start());
  const [a, b] = phones;
  const now = () => seen(phones, panels);
  const accept = () => b.controller.accept(b.controller.snapshot().gen, b.controller.snapshot().callId);
  const close = () => phones.forEach((item) => item.controller.dismiss(item.controller.snapshot().gen));
  await until(() => panels.every((panel) => panel.getSnapshot().canCall), 5_000);
  say("ready", now());

  for (const ender of [a, b]) {
    panels[0].call();
    say("rings after ms", await until(() => b.controller.snapshot().phase === "incomingRinging", 4_000));
    accept();
    say("both connected after ms", await until(() => phones.every((item) => item.controller.snapshot().connected), 8_000));
    ender.controller.hangUp(ender.controller.snapshot().gen, ender.controller.snapshot().callId);
    say("other side ended after ms", await until(() => phones.every((item) => item.controller.snapshot().phase === "ended"), 8_000));
    say("after End", now());
    close();
    await delay(300);
  }

  panels[0].call();
  await until(() => b.controller.snapshot().phase === "incomingRinging", 4_000);
  await until(() => phones.every((item) => item.controller.snapshot().phase === "ended"), 10_000);
  await delay(7_000);
  say("7 s after a ring nobody answered", now());

  close(); // no person can do this: there is no Close on the screen
  await delay(300);
  panels[0].call();
  await until(() => b.controller.snapshot().phase === "incomingRinging", 4_000);
  accept();
  await until(() => phones.every((item) => item.controller.snapshot().connected), 8_000);
  void b.controller.blockPeer(a.account.accountId);
  say("live microphone of the blocker at once", b.mic.tracks.filter((track) => track.live).length);
  say("other side ended by the block after ms", await until(() => a.controller.snapshot().phase === "ended", 8_000));
  close();
  await delay(3_500);
  say("after Block", now());

  stops.forEach((stop) => stop());
  phones.forEach((item) => {
    item.runtime.close();
    item.stopSocket();
  });
}, { warmupMinMessagesEach: "1", callRingTimeoutSeconds: "4", liveKitTokenTtlSeconds: "30" });

main().then(
  () => say("run", "finished"),
  (error: unknown) => {
    say("run failed", error instanceof Error ? error.message : "unknown");
    process.exitCode = 1;
  },
);
