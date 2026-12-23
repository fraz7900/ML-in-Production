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


import * as React from "../../projects/yaarian/apps/mobile/node_modules/react";
import {Button} from "../../projects/yaarian/apps/mobile/src/ui/kit";
import {CallNotices,HEAR_LABEL,HarnessCall} from "../../projects/yaarian/apps/mobile/dev/HarnessCall";
import {mountShimmed} from "../../projects/yaarian/apps/mobile/test-support/reactShim";
jest.mock("../../projects/yaarian/apps/mobile/node_modules/react", () => jest.requireActual("../../projects/yaarian/apps/mobile/test-support/reactShim").shimmedReact(jest.requireActual("../../projects/yaarian/apps/mobile/node_modules/react")));
jest.mock("../../projects/yaarian/apps/mobile/src/events/eventSocket",()=>({connectEvents:()=>()=>{}}));
type Found = React.ReactElement<Record<string, unknown>>;
const findAll = (node: unknown, match: (element: Found) => boolean): Found[] => {
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, match));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(match(element) ? [element] : []), ...Object.values(element.props).flatMap((value) => findAll(value, match))];
};
const texts = (tree: unknown) => findAll(tree, (element) => typeof element.props.text === "string").map((element) => element.props.text);
const button = (tree: unknown, label: string) => findAll(tree, (element) => element.type === Button && element.props.label === label)[0];
const press = (tree: unknown, label: string) => (button(tree, label)!.props.onPress as () => void)();

test("1266 hear available again in final minute",async()=>{
  const w=await world();
  const {a}=w;
  const notices=mountShimmed(CallNotices,{panel:a.panel,runtime:a.runtime,scope:a.scope});
  await connect(w);
  await wait(10);
  press(notices.render(),HEAR_LABEL);
  expect(a.view().heard).toBe(true);
  await wait(240);
  expect(a.view().seconds).toBeGreaterThanOrEqual(249);
  expect(button(notices.render(),HEAR_LABEL)).toBeDefined();
});
test("1143 brief remount keeps audio and final unmount stops live track",async()=>{
  const w=await world();
  const {a}=w;
  const mount=()=>{
    const screen=mountShimmed(HarnessCall,{scope:a.scope,session:{accountId:A,sessionToken:"test"},native:{},api:a.api,environment:"test",wsOrigin:"ws://127.0.0.1:3000",friendship:null} as never);
    screen.render();
    return screen;
  };
  const first=mount();
  await connect(w);
  first.unmount();
  await wait(0.5);
  const next=mount();
  await wait(2);
  expect(a.mic.tracks[0].live).toBe(true);
  next.unmount();
  await wait(1.1);
  expect(a.mic.tracks[0].live).toBe(false);
});
