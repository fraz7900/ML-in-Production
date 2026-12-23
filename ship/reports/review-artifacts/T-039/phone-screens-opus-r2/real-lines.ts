/**
 * Review run, round 2: two "phones" with the app's own ApiClient, event socket, call runtime, `pairPhones`, `createCallPanel`
 * and `createReport` against a REAL backend (own database, dropped at the end) with a 4-second ring.
 * Only sound, microphone, room and the statistics are fakes. It prints what each phone would write for the computer.
 * Run from projects/yaarian: node_modules/.bin/tsx ../../data/phone-screens-opus-r2/real-lines.ts
 */
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";

import { createCallPanel } from "../../projects/yaarian/apps/mobile/dev/callPanel";
import { createLineWriter } from "../../projects/yaarian/apps/mobile/dev/harnessLine";
import { createReport, type Sample } from "../../projects/yaarian/apps/mobile/dev/harnessReport";
import { pairPhones } from "../../projects/yaarian/apps/mobile/dev/pairing";
import { ApiClient } from "../../projects/yaarian/apps/mobile/src/api/client";
import { PATHS } from "../../projects/yaarian/apps/mobile/src/api/endpoints";
import { createAudioQueue } from "../../projects/yaarian/apps/mobile/src/calls/audioQueue";
import { callRuntimeFor } from "../../projects/yaarian/apps/mobile/src/calls/callScope";
import { refreshOnSocketStatus } from "../../projects/yaarian/apps/mobile/src/calls/refreshTriggers";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { connectEvents } from "../../projects/yaarian/apps/mobile/src/events/eventSocket";
import { eventsUrl } from "../../projects/yaarian/apps/mobile/src/events/serverEvents";
import { SessionScope } from "../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { FakeAudioBridge, FakeCapture, FakeRoom } from "../../projects/yaarian/apps/mobile/test-support/mediaFakes";
import { withBackend } from "../../projects/yaarian/scripts/e2e-backend";

(globalThis as { __DEV__?: boolean }).__DEV__ = true;

const say = (label: string, value: unknown) => console.log(`${label}: ${JSON.stringify(value)}`);
const SAMPLE: Sample = { up: { proto: "tcp", port: 17_881 }, down: { proto: "tcp", port: 17_881 }, bytesUp: 1, bytesDown: 1, energy: 0.1, mic: true };
type Line = { k: string; p?: string; b?: string; c: number | null; why?: string | null; s?: number };
const short = (line: Line) => `${line.k === "phase" ? line.p : line.k === "tap" ? `TAP ${line.b}` : `reading s=${line.s}`} c=${line.c}${line.why ? ` why=${line.why}` : ""}`;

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
    createRoom: () => (rooms.push(new FakeRoom(log)), rooms.at(-1)!),
    guard: { isInstalled: () => true, protect: () => undefined },
    sdk: { setLogLevel: () => undefined },
  };
  const runtime = callRuntimeFor(scope, { selfId: account.accountId, environment: "test", native: native as never, acceptEnabled: true, captureEnabled: true })!;
  const { controller } = runtime;
  const lines: Line[] = [];
  const report = createReport(createLineWriter((line) => lines.push(JSON.parse(line.slice(10)) as Line)));
  const stopReport = report.watch(controller, async () => SAMPLE);
  const stopSocket = connectEvents({
    url: eventsUrl(base.origin.replace("http", "ws"), PATHS.events),
    token: account.sessionToken,
    onEvent: (event) => scope.bus.publish(event),
    onStatus: (status) => refreshOnSocketStatus(runtime, status),
  });
  const reads = { now: 0, most: 0, all: 0 };
  const counted = {
    getCallConsent: async (id: Parameters<typeof api.getCallConsent>[0]) => {
      reads.all += 1;
      reads.now += 1;
      reads.most = Math.max(reads.most, reads.now);
      try {
        return await api.getCallConsent(id);
      } finally {
        reads.now -= 1;
      }
    },
  };
  const paired = pairPhones({ api, me: account.accountId, requestMicrophone: async () => "granted", pollMs: 500, stepLimitMs: 30_000 });
  const at = () => [controller.snapshot().gen, controller.snapshot().callId] as const;
  let from = 0;
  return {
    account, mic, rooms, runtime, controller, counted, reads, paired,
    accept: () => controller.accept(...at()),
    end: () => controller.hangUp(...at()),
    close: () => controller.dismiss(controller.snapshot().gen),
    /** The lines since the last time this was asked. */
    said: () => {
      const fresh = lines.slice(from).map(short);
      from = lines.length;
      return fresh;
    },
    stop: () => {
      stopReport();
      runtime.close();
      stopSocket();
    },
  };
}

async function until(check: () => boolean, ms: number): Promise<number> {
  const start = performance.now();
  while (!check() && performance.now() - start < ms) await delay(20);
  return check() ? Math.round(performance.now() - start) : -1;
}

const main = () => withBackend(async (base) => {
  const phones = await Promise.all([phone(base, "TesterAlpha"), phone(base, "TesterBravo")]);
  const [a, b] = phones as [(typeof phones)[number], (typeof phones)[number]];
  const results = await Promise.all(phones.map((item) => item.paired));
  say("paired", results.map((result) => result.ok));
  const panels = results.map((result, index) => createCallPanel({ api: phones[index]!.counted, runtime: phones[index]!.runtime, friendship: result.ok ? result.friendship : null }));
  const stops = panels.map((panel) => panel.start());
  const [pa] = panels as [(typeof panels)[number], (typeof panels)[number]];
  const views = () => panels.map((panel) => panel.getSnapshot());
  const phase = (name: string) => phones.every((item) => item.controller.snapshot().phase === name);
  const peers = (there: boolean) => phones.forEach((item) => item.rooms.at(-1)!.setPeer(there));
  const show = (label: string) => phones.forEach((item, index) => console.log(`${label}, ${index === 0 ? "caller" : "callee"}: ${item.said().join(" | ")}`));
  const connect = async () => {
    pa.call();
    await until(() => b.controller.snapshot().phase === "incomingRinging", 4_000);
    b.accept();
    return until(() => phones.every((item) => item.controller.snapshot().connected), 8_000);
  };
  await until(() => panels.every((panel) => panel.getSnapshot().canCall), 5_000);

  say("connected after ms", await connect());
  await delay(1_200);
  say("1122 alone in the room, seconds", views().map((view) => view.seconds));
  peers(true);
  await delay(5_600);
  say("1122 with the other, seconds", views().map((view) => view.seconds));
  a.end();
  say("other side ended after ms", await until(() => phase("ended"), 8_000));
  await delay(300);
  show("CALL 1 (5.6 s together, the caller taps End)");

  phones.forEach((item) => item.close());
  await until(() => panels.every((panel) => panel.getSnapshot().canCall), 5_000);
  await connect();
  peers(true);
  await delay(1_000);
  phones.forEach((item) => item.said());
  peers(false);
  await delay(6_000);
  peers(true);
  await delay(300);
  show("DROP OUT of 6 s in call 2");
  a.rooms.at(-1)!.emitDisconnected();
  await until(() => phase("ended"), 8_000);
  say("1123 lost", views().map((view) => view.lost));
  show("CALL 2 lost on the caller");

  phones.forEach((item) => item.close());
  await until(() => panels.every((panel) => panel.getSnapshot().canCall), 5_000);
  pa.call();
  await until(() => b.controller.snapshot().phase === "incomingRinging", 4_000);
  await until(() => phase("ended"), 10_000);
  say("1121 Call again after a ring nobody answered, ms", await until(() => panels.every((panel) => panel.getSnapshot().canCall), 5_000));
  show("CALL 3 nobody answers");

  await connect();
  peers(true);
  await delay(500);
  void b.controller.blockPeer(a.account.accountId);
  say("live microphones of the blocker at once", b.mic.tracks.filter((track) => track.live).length);
  await until(() => phase("ended"), 8_000);
  phones.forEach((item) => item.close());
  const offered = [false, false];
  const end = performance.now() + 5_000;
  while (performance.now() < end) {
    views().forEach((view, index) => (offered[index] ||= view.canCall));
    await delay(10);
  }
  say("1141 Call offered at any moment in the 5 s after Block and Close", offered);
  say("1141 refused", views().map((view) => view.refused));
  show("CALL 4 the callee taps Block");
  say("1144 most reads at once", phones.map((item) => item.reads.most));

  stops.forEach((stop) => stop());
  phones.forEach((item) => item.stop());
}, { warmupMinMessagesEach: "1", callRingTimeoutSeconds: "4", liveKitTokenTtlSeconds: "30" });

main().then(
  () => say("run", "finished"),
  (error: unknown) => {
    say("run failed", error instanceof Error ? error.message : "unknown");
    process.exitCode = 1;
  },
);
