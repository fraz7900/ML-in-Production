/** T-039 S4.2a: two test phones with the app's real call runtime and fake native parts, against a small fake server. */
import type { AccountId, Call, ServerEvent } from "@yaarian/shared";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { createCallPanel } from "../dev/callPanel";
import { createLineWriter } from "../dev/harnessLine";
import { createReport } from "../dev/harnessReport";
import { ApiError } from "../src/api/errors";
import { createAudioQueue } from "../src/calls/audioQueue";
import { callRuntimeFor } from "../src/calls/callScope";
import { NATIVE_CAPTURE_ENABLED } from "../src/calls/captureConfig";
import { EventBus } from "../src/events/bus";
import { SessionScope } from "../src/sync/sessionScope";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "../test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom } from "../test-support/mediaFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));

const A = ME as AccountId;
const B = FRIEND as AccountId;
const settle = () => jest.advanceTimersByTimeAsync(0);
const wait = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1_000);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function world(capture: { captureEnabled?: boolean } = { captureEnabled: true }) {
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
      // As the real client: the consent read is a `send`, and an aborted request fails like a lost connection.
      send: async (spec: { method: string; path: string; body?: unknown; signal?: AbortSignal }): Promise<unknown> => {
        if (!spec.path.endsWith("/call-consent")) return send(me)(spec);
        const aborted = new Promise<never>((_resolve, reject) => spec.signal?.addEventListener("abort", () => reject(new ApiError("network", 0))));
        return Promise.race([api.getCallConsent(), aborted]);
      },
      block: async (): Promise<void> => {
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
      createRoom: () => (rooms.push(new FakeRoom(log)), rooms.at(-1)!),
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
  for (const phone of [a, b]) phone.rooms.at(-1)!.setPeer(true); // each is now in the other's room
  await settle();
}


const said = async () => (await jest.requireActual("../src/viewmodel/callUi")) as typeof import("../src/viewmodel/callUi");
const statusOf = async (phone: Awaited<ReturnType<typeof world>>["a"]) => (await said()).callOverlayModel(phone.state(), { peerLabel: "Your friend", acceptEnabled: true })?.status ?? null;

test("the microphone takes 0.7 s to publish and the other person is already there: which sentence stands on the screen", async () => {
  const w = await world();
  const push = w.a.rooms.push.bind(w.a.rooms);
  w.a.rooms.push = (...rooms) => (rooms.forEach((room) => ((room.holdPublish = true), (room.hasPeer = true))), push(...rooms));
  w.a.panel.call();
  await settle();
  w.b.accept();
  await wait(1);
  const during = await statusOf(w.a);
  w.a.rooms[0]!.completePublish();
  await settle();
  expect([during, await statusOf(w.a)]).toEqual(["Connecting audio…", "On a call with Your friend"]);
});

test.each([["the event first", false], ["the room closed first", true]])("a good End on A, %s: what B says", async (_name, roomFirst) => {
  const w = await world();
  await connect(w);
  if (roomFirst) w.b.rooms[0]!.emitDisconnected(); // the server deletes the room at End; here that arrives before `call.ended`
  w.a.end();
  await wait(1);
  w.b.close();
  const { lost } = w.b.view();
  await wait(1);
  expect([w.a.state().endedReason, lost]).toEqual(["hangup", false]);
});

test("every end of the table, word for word", async () => {
  const ends: Record<string, (string | null)[]> = {};
  const run = async (name: string, act: (w: Awaited<ReturnType<typeof world>>) => void, ringing = false) => {
    const w = await world();
    if (ringing) {
      w.a.panel.call();
      await settle();
    } else await connect(w);
    act(w);
    await wait(1);
    ends[name] = [await statusOf(w.a), await statusOf(w.b)];
  };
  await run("End on A", (w) => w.a.end());
  await run("Block on B", (w) => void w.b.controller.blockPeer(A));
  await run("A loses the connection", (w) => w.a.rooms[0]!.emitDisconnected());
  await run("Decline on B", (w) => w.b.end(), true);
  await run("Cancel on A", (w) => w.a.end(), true);
  expect(ends).toEqual({
    "End on A": ["The call ended.", "The call ended."],
    "Block on B": ["The call ended.", "This call can't continue."],
    "A loses the connection": ["The call lost its connection.", "The call ended."],
    "Decline on B": ["The call was declined.", "The call was declined."],
    "Cancel on A": ["The call was cancelled.", "The call was cancelled."],
  });
});
