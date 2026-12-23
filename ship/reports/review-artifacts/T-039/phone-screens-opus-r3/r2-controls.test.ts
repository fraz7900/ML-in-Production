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

import * as React from "react";
import {Button} from "../src/ui/kit";
import {CallNotices,HEAR_LABEL,HarnessCall} from "../dev/HarnessCall";
import {mountShimmed} from "../test-support/reactShim";
jest.mock("react", () => jest.requireActual("../test-support/reactShim").shimmedReact(jest.requireActual("react")));
jest.mock("../src/events/eventSocket",()=>({connectEvents:()=>()=>{}}));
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

import { CallControls, HEAR_AGAIN_TEXT, READY_TEXT, REFUSED_TEXT } from "../dev/HarnessCall";
import { report as appReport } from "../dev/harnessReport";

/** The whole screen, with the app's own CallLayer drawn from the element it returns. */
const open = (phone: Awaited<ReturnType<typeof world>>["a"], self: AccountId) => {
  const screen = mountShimmed(HarnessCall, { scope: phone.scope, session: { accountId: self, sessionToken: "test" }, native: {}, api: phone.api, environment: "test", wsOrigin: "ws://127.0.0.1:3000", friendship: phone.friendship } as never);
  return { screen, tree: screen.render() };
};
const partOf = (tree: unknown, type: unknown) => findAll(tree, (element) => element.type === type)[0]!;

test("the real screen closed while a Block is on its way: microphone off, both wrappers given back, a new screen works", async () => {
  const w = await world();
  const { a } = w;
  a.stop();
  const own = [a.controller.accept, a.controller.hangUp, a.controller.blockPeer];
  const finish = a.runtime.finish;
  const taps = jest.spyOn(appReport, "watch");
  const first = open(a, A);
  await connect(w);
  let answer!: () => void;
  const real = a.api.block;
  a.api.block = () => new Promise<void>((resolve) => (answer = resolve)).then(real);
  const done = a.controller.blockPeer(B);
  expect(a.mic.tracks[0]!.live).toBe(false);
  first.screen.unmount();
  expect([a.controller.accept, a.controller.hangUp, a.controller.blockPeer]).toEqual(own);
  expect(a.runtime.finish).toBe(finish);
  await wait(2);
  answer();
  expect(await done).toBe("ok");
  const second = open(a, A);
  await wait(1);
  const controls = mountShimmed(CallControls, partOf(second.tree, CallControls).props as never);
  expect(texts(controls.render())).toContain(REFUSED_TEXT);
  expect(button(controls.render(), "Call again")).toBeUndefined();
  expect(button(controls.render(), "Call")).toBeUndefined();
  second.screen.unmount();
  taps.mockRestore();
});

test("what the person sees while a Block takes long: 'Ready. Tap Call ...' and no button", async () => {
  const w = await world();
  const { a } = w;
  a.stop();
  const { screen, tree } = open(a, A);
  await connect(w);
  a.api.block = () => new Promise(() => undefined);
  void a.controller.blockPeer(B);
  a.close();
  await wait(10);
  const controls = mountShimmed(CallControls, partOf(tree, CallControls).props as never).render();
  const seen = { ready: texts(controls).includes(READY_TEXT), call: button(controls, "Call again") !== undefined };
  screen.unmount();
  expect(seen).not.toEqual({ ready: true, call: false });
});

test("the hear button: Noted, then the question from 4:00, then Noted", async () => {
  const w = await world();
  const notices = mountShimmed(CallNotices, { panel: w.a.panel, runtime: w.a.runtime, scope: w.a.scope } as never);
  await connect(w);
  const seen = () => {
    const tree = notices.render();
    const text = JSON.stringify(tree);
    return [button(tree, HEAR_LABEL) !== undefined, text.includes("Noted."), text.includes(HEAR_AGAIN_TEXT)];
  };
  const steps = [seen()];
  await wait(20);
  press(notices.render(), HEAR_LABEL);
  steps.push(seen());
  await wait(225);
  steps.push(seen());
  press(notices.render(), HEAR_LABEL);
  steps.push(seen());
  expect(steps).toEqual([[true, false, false], [false, true, false], [true, false, true], [false, true, false]]);
});
