/** T-039 S4.2a: two test phones with the app's real call runtime and fake native parts, against a small fake server. */
import type { AccountId, Call, ServerEvent } from "@yaarian/shared";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { createCallPanel } from "../../projects/yaarian/apps/mobile/dev/callPanel";
import { ApiError } from "../../projects/yaarian/apps/mobile/src/api/errors";
import { createAudioQueue } from "../../projects/yaarian/apps/mobile/src/calls/audioQueue";
import { callRuntimeFor } from "../../projects/yaarian/apps/mobile/src/calls/callScope";
import { NATIVE_CAPTURE_ENABLED } from "../../projects/yaarian/apps/mobile/src/calls/captureConfig";
import { EventBus } from "../../projects/yaarian/apps/mobile/src/events/bus";
import { SessionScope } from "../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "../../projects/yaarian/apps/mobile/test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom } from "../../projects/yaarian/apps/mobile/test-support/mediaFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const A = ME as AccountId;
const B = FRIEND as AccountId;
const settle = () => jest.advanceTimersByTimeAsync(0);
const wait = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1_000);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function world(capture: { captureEnabled?: boolean } = { captureEnabled: true }, hold=false) {
  const buses = new Map<AccountId, EventBus>();
  let friends = true;
  let call: Call | null = null;
  let calls = 0;
  const publish = (to: AccountId[], event: object) => queueMicrotask(() => to.forEach((id) => buses.get(id)!.publish({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event } as ServerEvent)));
  const end = (state: Call["state"], type: string) => {
    call = { ...call!, state };
    publish([A, B], { type, callId: call.id, reason: "hangup" });
  };

  const send = (me: AccountId) => async (spec: { method: string; path: string; body?: unknown }) => {
    if (spec.path === "/v1/calls") {
      if (!friends) throw new ApiError("not_found", 404);
      calls += 1;
      const id = `${CALL_ID.slice(0, -1)}${calls}`;
      call = makeCall({ id, caller: me, callee: me === A ? B : A, ringExpiresAt: new Date(Date.now() + 60_000).toISOString() } as never);
      publish([call.callee as AccountId], { type: "call.ringing", call });
    } else if (spec.path.endsWith("/token")) {
      return { token: "jwt", serverUrl: "ws://127.0.0.1:17880", expiresAt: new Date(Date.now() + 30_000).toISOString() };
    } else if (spec.path.endsWith("/actions")) {
      const { action } = spec.body as { action: string };
      if (action === "accept") {
        call = { ...call!, state: "accepted" };
        publish([A, B], { type: "call.accepted", callId: call.id });
        return { call, acceptedByThisSession: true };
      }
      if (action === "decline") end("declined", "call.declined");
      else if (action === "cancel") end("cancelled", "call.cancelled");
      else end("ended", "call.ended");
    }
    return { call: call!, acceptedByThisSession: undefined };
  };

  const phone = (me: AccountId) => {
    const log: string[] = [];
    const rooms: FakeRoom[] = [];
    const mic = new FakeCapture(log);
    const bus = new EventBus();
    buses.set(me, bus);
    const api = {
      send: send(me),
      block: async () => {
        friends = false;
        if (call !== null && (call.state === "ringing" || call.state === "accepted")) end("ended", "call.ended");
      },
      getCallConsent: async () => {
        if (!friends) throw new ApiError("not_found", 404);
        return { friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true };
      },
    };
    const scope = new SessionScope({ api: api as never, bus });
    const native = {
      audio: createAudioQueue(new FakeAudioBridge(log)),
      capture: mic,
      createRoom: () => {const room=new FakeRoom(log); room.holdConnect=hold; rooms.push(room); return room;},
      guard: { isInstalled: () => true, protect: () => undefined },
      sdk: { setLogLevel: () => undefined },
    };
    const runtime = callRuntimeFor(scope, { selfId: me, environment: "test", native, acceptEnabled: true, ...capture })!;
    const friendship = { id: FRIENDSHIP, friend: me === A ? B : A, friendHandle: "x", since: "" } as never;
    const panel = createCallPanel({ api: api as never, runtime, friendship });
    const stop = panel.start();
    const { controller } = runtime;
    return {
      api, friendship, panel, controller, rooms, mic, scope, runtime, stop,
      view: () => panel.getSnapshot(),
      state: () => controller.snapshot(),
      accept: () => controller.accept(controller.snapshot().gen, controller.snapshot().callId!),
      end: () => controller.hangUp(controller.snapshot().gen, controller.snapshot().callId!),
      close: () => controller.dismiss(controller.snapshot().gen),
    };
  };
  const phones = { a: phone(A), b: phone(B) };
  await settle();
  return phones;
}

async function connect({ a, b }: Awaited<ReturnType<typeof world>>) {
  a.panel.call();
  await settle();
  b.accept();
  await wait(1);
}


test("End during joining and delayed connections",async()=>{
  const w=await world({captureEnabled:true},true);
  w.a.panel.call();
  await wait(2);
  expect(w.b.state().phase).toBe("incomingRinging");
  expect(w.b.mic.permissionRequests).toBe(0);
  w.b.accept();
  await wait(1);
  for (const p of [w.a,w.b]) expect(p.state().phase).toBe("joining");
  w.a.end();
  await wait(1);
  for (const p of [w.a,w.b]) p.rooms[0]!.pendingConnect!.resolve();
  await wait(1);
  for (const p of [w.a,w.b]) {
    expect(p.rooms[0]!.connected).toBe(false);
    expect(p.mic.acquires).toHaveLength(0);
  }
});

test("1141: after Block and Close, never re-offer Call again", async () => {
  const w = await world();
  await connect(w);
  await w.a.controller.blockPeer(B);
  await settle();
  w.a.close();
  w.b.close();
  expect([w.a.view().canCall, w.b.view().canCall]).toEqual([false,false]);
});

test("1141: late positive cannot override a newer refusal", async () => {
  const {a} = await world();
  const yes = await a.api.getCallConsent();
  let complete!: () => void;
  jest.spyOn(a.api, "getCallConsent").mockImplementationOnce(() => new Promise(resolve => {
    complete = () => resolve(yes);
  }));
  await wait(3);
  await a.controller.blockPeer(B);
  await wait(3);
  expect(a.view()).toMatchObject({refused:true, canCall:false});
  complete();
  await settle();
  expect(a.view()).toMatchObject({refused:true, canCall:false});
});

test("1142: failed first read leaves no button or refusal", async () => {
  const {a} = await world();
  a.stop();
  jest.spyOn(a.api,"getCallConsent").mockRejectedValue(new ApiError("network",0));
  const panel = createCallPanel({api:a.api as never,runtime:a.runtime,friendship:a.friendship});
  const stop = panel.start();
  await wait(90);
  expect(panel.getSnapshot()).toMatchObject({canCall:false,refused:false});
  stop();
});

test("screen cleanup without a scope close versus scope close", async () => {
  const w = await world();
  await connect(w);
  w.a.stop();
  await wait(10);
  expect(w.a.mic.tracks[0]!.live).toBe(true);
  w.a.scope.close();
  expect(w.a.mic.tracks[0]!.live).toBe(false);
});

test("callee ends, room loss, or session finish stops both tracks", async () => {
  for (const action of ["end","loss","finish"]) {
    const w = await world();
    await connect(w);
    expect(w.b.mic.tracks[0]!.live).toBe(true);
    if(action==="end") w.b.end();
    if(action==="loss") w.b.rooms[0]!.emitDisconnected();
    if(action==="finish") await w.b.runtime.finish!();
    expect(w.b.mic.tracks[0]!.live).toBe(false);
    await wait(1);
    expect(w.a.mic.tracks[0]!.live).toBe(false);
  }
});
