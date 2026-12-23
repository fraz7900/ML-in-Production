// F-T-014-2102. Real controller and media adapter, fake native bridges and fake room.
import { createCallRuntime } from "../src/calls/callRuntime";
import { createAudioQueue } from "../src/calls/audioQueue";
import { EventBus } from "../src/events/bus";
import * as runtimeFakes from "../test-support/callFakes";
import { FakeAudioBridge, FakeCapture, FakeRoom, flush } from "../test-support/mediaFakes";

function markerDevice() {
  const log: string[] = [];
  const clock = new runtimeFakes.FakeClock();
  const api = new runtimeFakes.FakeApi(log, { mode: "auto", now: clock.now });
  const bus = new EventBus();
  const room = new FakeRoom(log);
  const capture = new FakeCapture(log);
  const runtime = createCallRuntime({
    api, bus, selfId: runtimeFakes.ME, environment: "production", now: clock.now, setTimer: clock.setTimer,
    blockPeer: async () => undefined, acceptEnabled: true, captureEnabled: true,
    native: {
      audio: createAudioQueue(new FakeAudioBridge(log)), capture, createRoom: () => room,
      guard: { isInstalled: () => true, protect: () => undefined }, sdk: { setLogLevel: () => undefined },
    },
  });
  return { runtime, bus, api, clock, room, capture, log };
}

test("two ambiguous accept replies, only the winner publishes one live track", async () => {
  const winner = markerDevice();
  const loser = markerDevice();
  const ring = runtimeFakes.incoming(winner.clock);
  for (const device of [winner, loser]) {
    device.bus.publish(runtimeFakes.ringing(ring));
    device.runtime.controller.accept(device.runtime.controller.snapshot().gen, ring.id);
    device.api.last("accept").reject(runtimeFakes.apiError("network", 0));
  }
  await flush();
  for (const device of [winner, loser]) {
    expect(device.log).not.toContain("api:token");
    expect(device.room.publications).toHaveLength(0);
    device.api.last("get").resolve(runtimeFakes.view({ ...ring, state: "accepted" }, device === winner));
  }
  await flush();
  expect(winner.room.publications).toHaveLength(1);
  expect(winner.room.publications[0]?.track).toBe(winner.capture.tracks[0]);
  expect(winner.capture.tracks[0]).toMatchObject({ live: true, enabled: true });
  expect(winner.runtime.controller.snapshot()).toMatchObject({ phase: "active", connected: true });
  expect(winner.log.filter(item => item === "api:token")).toHaveLength(1);
  expect(loser.runtime.controller.snapshot().endedReason).toBe("answeredElsewhere");
  expect(loser.log).not.toContain("api:token");
  expect(loser.capture.permissionRequests).toBe(0);
  expect(loser.room.publications).toHaveLength(0);
  for (const device of [winner, loser]) {
    expect(device.api.of("end")).toHaveLength(0);
    device.runtime.close();
  }
});
