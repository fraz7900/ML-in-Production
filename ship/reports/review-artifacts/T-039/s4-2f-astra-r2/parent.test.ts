/**
 * T-039 S4.2f: two phones, each with the test screen's own parts mounted as the app mounts them (`HarnessCall` with the
 * app's `CallLayer`, call screen and controller). The person's taps go through the buttons of those parts.
 */
import type { AccountId, Call, ServerEvent } from "@yaarian/shared";
import * as React from "react";
import { AppState } from "react-native";

import { createCallPanel, offerOf } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/dev/callPanel";
import { BLOCK_MISSED_TEXT, BLOCK_UNKNOWN_TEXT, BLOCKING_TEXT, CallControls, CallNotices, HarnessCall, HEAR_AGAIN_TEXT, HEAR_LABEL, READY_TEXT, REFUSED_TEXT, STILL_CHECKING_TEXT, CHECKING_TEXT } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/dev/HarnessCall";
import { createLineWriter } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/dev/harnessLine";
import { createReport } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/dev/harnessReport";
import { ApiError } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/api/errors";
import { createAudioQueue } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/calls/audioQueue";
import { CallController } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/calls/CallController";
import { callRuntimeFor } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/calls/callScope";
import { EventBus } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/events/bus";
import { SessionScope } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/sync/sessionScope";
import { CallLayer } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/ui/CallLayer";
import { CallOverlay } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/ui/CallOverlay";
import { Button } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/ui/kit";
import { CALL_ID, FRIEND, FRIENDSHIP, ME, makeCall } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/test-support/fixtures";
import { FakeAudioBridge, FakeCapture, FakeRoom } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/test-support/mediaFakes";
import { mountShimmed } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/test-support/reactShim";
import { deferred } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/test-support/storageFakes";

const mockSockets = new Map<string, (event: ServerEvent) => void>();
jest.mock("react", () =>
  (jest.requireActual("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/test-support/reactShim") as typeof import("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/events/eventSocket", () => ({
  connectEvents: (options: { token: string; onEvent: (event: ServerEvent) => void }) => (mockSockets.set(options.token, options.onEvent), () => undefined),
}));

const A = ME as AccountId;
const B = FRIEND as AccountId;
const settle = () => jest.advanceTimersByTimeAsync(0);
const wait = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1_000);
const appState = AppState as unknown as { currentState: unknown };
let appListeners: ((state: string) => void)[] = [];

beforeEach(() => {
  jest.useFakeTimers();
  appState.currentState = "active";
  appListeners = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, listener) => {
    appListeners.push(listener as (state: string) => void);
    return { remove: () => void (appListeners = appListeners.filter((item) => item !== listener)) } as never;
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

type Found = React.ReactElement<Record<string, unknown>>;
const findAll = (node: unknown, type: unknown): Found[] => {
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, type));
  if (!React.isValidElement(node)) return [];
  const element = node as Found;
  return [...(element.type === type ? [element] : []), ...Object.values(element.props).flatMap((value) => findAll(value, type))];
};
const textsOf = (node: unknown): string[] => {
  if (Array.isArray(node)) return node.flatMap(textsOf);
  if (typeof node === "string") return [node];
  if (!React.isValidElement(node)) return [];
  const { text, children } = (node as Found).props;
  return [...(typeof text === "string" ? [text] : []), ...textsOf(children)];
};
const press = (tree: unknown, label: string) => (findAll(tree, Button).find((item) => item.props.label === label)!.props.onPress as () => void)();

/** `order`: what reaches the other phone first when a call ends, the closed room or the event. */
async function world(order: "event" | "room" = "event", reuse?:any) {
  let friends = true;
  let call: Call | null = null;
  let calls = 0;
  const rooms = new Map<AccountId, FakeRoom[]>([[A, []], [B, []]]);
  const publish = (to: AccountId[], event: object) => queueMicrotask(() => to.forEach((id) => mockSockets.get(id)!({ v: 1, eventId: "evt_HHHHHHHHHHHHHHHHHHHHHH", ...event } as ServerEvent)));
  const end = (by: AccountId, state: Call["state"], type: string) => {
    if (call === null || (call.state !== "ringing" && call.state !== "accepted")) return;
    call = { ...call, state };
    const closeRoom = () => {
      const room = rooms.get(by === A ? B : A)!.at(-1);
      if (room?.connected) room.emitDisconnected();
    };
    if (order === "room") closeRoom();
    publish([A, B], { type, callId: call.id, reason: "hangup" });
    if (order === "event") queueMicrotask(() => queueMicrotask(closeRoom));
  };
  const send = (me: AccountId) => async (spec: { path: string; body?: unknown }) => {
    if (spec.path === "/v1/calls") {
      calls += 1;
      call = makeCall({ id: `${CALL_ID.slice(0, -1)}${calls}`, caller: me, callee: me === A ? B : A, ringExpiresAt: new Date(Date.now() + 60_000).toISOString() } as never);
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
      if (action === "decline") end(me, "declined", "call.declined");
      else if (action === "cancel") end(me, "cancelled", "call.cancelled");
      else end(me, "ended", "call.ended");
    }
    return { call: call!, acceptedByThisSession: undefined };
  };

  const phone = (me: AccountId) => {
    const readings:any[]=[]; const lines: string[] = [];
    const broken = { writer: false };
    const report = me===A&&reuse ? reuse : createReport(
      createLineWriter((line) => {
        if(line.includes('"reading"')) readings.push(JSON.parse(line.slice(10))); if (broken.writer) throw new Error("console");
        const { k, p, b, c, why, s } = JSON.parse(line.slice("YHARNESS1 ".length)) as Record<string, string | number | null>;
        lines.push([k === "tap" ? `tap ${b}` : (p ?? k), c, why ?? s].filter((word) => word !== null && word !== undefined).join(" "));
      }),
      Date.now,
    );
    const api = {lateSuccess:new Set<any>(),
      send: async (spec: { path: string; body?: unknown; signal?: AbortSignal }): Promise<unknown> => {
        if (!spec.path.endsWith("/call-consent")) return send(me)(spec);
        const aborted = new Promise<never>((_resolve, reject) => spec.signal?.addEventListener("abort", () => reject(new ApiError("network", 0))));
        return Promise.race([api.consent(spec.signal), aborted]);
      },
      consent: async (signal?: AbortSignal) => {
        if (signal?.aborted) throw new ApiError("network", 0);
        if (!friends) throw new ApiError("not_found", 404);
        return { friendshipId: FRIENDSHIP, mine: true, mutual: true, warmedUp: true };
      },
      block: async (): Promise<void> => {
        friends = false;
        end(me, "ended", "call.ended");
      },
    };
    const log: string[] = [];
    const mic = new FakeCapture(log);
    const scope = new SessionScope({ api: api as never, bus: new EventBus() });
    const native = {
      audio: createAudioQueue(new FakeAudioBridge(log)),
      capture: mic,
      createRoom: () => (rooms.get(me)!.push(new FakeRoom(log)), rooms.get(me)!.at(-1)!),
      guard: { isInstalled: () => true, protect: () => undefined },
      sdk: { setLogLevel: () => undefined },
      // B's readings fail: the line is still written (F-T-039-1264).
      probed:()=>({ room:null,track:mic.tracks.at(-1)??null }), ...(me === B ? { probed: () => ({ room: null, get track(): never { throw new Error("native"); } }) } : {}),
    };
    const runtime = callRuntimeFor(scope, { selfId: me, environment: "test", native, acceptEnabled: true, captureEnabled: true })!;
    const finish = runtime.finish;
    const friendship = { id: FRIENDSHIP, friend: me === A ? B : A, friendHandle: "x", since: "" } as never;
    const session = { accountId: me, sessionToken: me, handle: "x", expiresAt: "" } as never;
    const props = { api: api as never, session, scope, wsOrigin: "ws://127.0.0.1:3000", environment: "test" as const, native, friendship, report };
    const mount = () => {
      const screen = mountShimmed(HarnessCall, props, { rerunEffects: true });
      const tree = screen.render();
      const layer = mountShimmed(CallLayer, findAll(tree, CallLayer)[0]!.props as never);
      layer.render();
      return { screen, layer, controls: findAll(tree, CallControls)[0]!.props as never };
    };
    let parts = mount();
    const overlay = () => findAll(parts.layer.render(), CallOverlay)[0];
    const controls = () => mountShimmed(CallControls, parts.controls).render();
    const notices = () => mountShimmed(CallNotices, findAll(overlay(), CallNotices)[0]!.props as never).render();
    const tap = (key: string) => {
      const shown = overlay()!;
      const actions = (shown.props.model as { actions: { key: string }[] }).actions.map((action) => action.key);
      expect(actions).toContain(key);
      (shown.props.onAction as (key: string) => void)(key);
    };
    return {
      props, readings, overlay, api, scope, runtime, finish, mic, lines, broken, tap, notices,
      retained:()=>findAll(controls(),Button)[0]?.props.onPress as ()=>void, panel: () => (parts.controls as unknown as { panel: { subscribe: (listener: () => void) => void } }).panel,
      words: () => textsOf(controls()),
      button: () => findAll(controls(), Button)[0]?.props.label,
      call: () => press(controls(), findAll(controls(), Button)[0]!.props.label as string),
      block: () => (overlay()!.props.safety as Found).props.blockPeer as (peer: string) => Promise<string>,
      close: () => {
        if (overlay() !== undefined) tap("dismiss");
      },
      took: () => lines.splice(0),
      unmount: () => parts.screen.unmount(),
      mount: () => void (parts = mount()),
    };
  };
  const phones = { a: phone(A), b: phone(B) };
  await settle();
  return { ...phones, rooms };
}
type World = Awaited<ReturnType<typeof world>>;

async function connect({ a, b, rooms }: World) {
  a.call();
  await settle();
  b.tap("accept");
  await wait(1);
  for (const id of [A, B]) rooms.get(id)!.at(-1)!.setPeer(true);
  await settle();
}
const next = async ({ a, b }: World) => {
  await wait(1);
  a.close();
  b.close();
  await wait(1);
};


import {SafetyPanel} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/ui/ReportPanel";
import {SafetyNotices} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/ui/SafetyNotices";
import {safetyOutboxFor} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import {ApiClient} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/api/client";
const realBlock=(a:World['a'])=>press(mountShimmed(SafetyPanel,(a.overlay()!.props.safety as Found).props as never).render(),'Block');
const box=(a:World['a'])=>mountShimmed(SafetyNotices,{outbox:safetyOutboxFor(a.scope)!,blockPeer:(p)=>a.runtime.controller.blockPeer(p)}).render();

import {HarnessPairing} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/dev/CallHarness";
import {createHarnessNative} from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/dev/harnessNative";
jest.mock("livekit-client",()=>({Room:class {}}));
jest.mock("@livekit/react-native",()=>({}));
jest.mock("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/calls/fetchGuard",()=>({installFetchGuard:()=>({})}));
jest.mock("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/src/calls/nativeBridges",()=>({createAndroidDevNative:(props:any)=>({...props,capture:{requestPermission:async()=>"granted",acquire:async()=>({live:true,enabled:true,nativeMuted:false})}})}));
test("1541 real parent and harness native lose the kept capture on rebuild",async()=>{
 const api={getCatalog:async()=>({languages:[],interests:[]}),saveMyProfile:async()=>{},listFriends:async()=>({items:[{id:FRIENDSHIP,friend:B}]}),listFriendRequests:async()=>({items:[]}), discover:async()=>({items:[]}),getCallConsent:async()=>({mutual:true,mine:true,warmedUp:true}),send:async()=>({friendshipId:FRIENDSHIP,mutual:true,mine:true,warmedUp:true})};
 const scope=new SessionScope({api:api as never,bus:new EventBus()});
 const props={scope,session:{accountId:A,sessionToken:A},wsOrigin:'ws://127.0.0.1:3000',environment:'test',api};
 async function mount(){
 const parent=mountShimmed(HarnessPairing,props as never);parent.render();await settle();
 const inner=findAll(parent.render(),HarnessCall)[0].props as any;
 expect(inner.friendship.friend).toBe(B);
 const child=mountShimmed(HarnessCall,inner);child.render();
 return {tree:child.render(),native:inner.native,runtime:callRuntimeFor(scope,inner),stop:()=>{child.unmount();parent.unmount()}};
 }
 const first=await mount();const track=await first.native.capture.acquire({});expect(first.native.probed().track).toBe(track);
 first.stop();const second=await mount();expect(second.runtime).toBe(first.runtime);
 expect(second.native.probed().track).toBe(track);
 await second.runtime.controller.blockPeer(B);
 safetyOutboxFor(scope)!.sent({kind:"block",accountId:B});
 second.stop();api.listFriends=async()=>({items:[]});
 const third=await mount();await wait(301);
 const tree=mountShimmed(CallControls,findAll(third.tree,CallControls)[0].props as never).render();
 expect(textsOf(tree)).toContain(REFUSED_TEXT);
 third.stop();scope.close()
});
test("1547 one app report with two successive sessions",async()=>{
 const w=await world();await connect(w);const {a}=w;
 const gate=deferred<void>();a.api.block=()=>gate.promise;const pending=a.block()(B);
 a.unmount();a.scope.close();w.b.unmount();w.b.scope.close();
 const second=await world('event',a.props.report);await connect(second);
 expect(a.lines.at(-1)).toBe("connected 2");gate.resolve();await pending;await settle();
 expect(second.a.mic.tracks[0].live).toBe(true);
 expect(a.lines).not.toContain("blocked 2");
});
test("1548 confirmed refusal with safety notice still offering retry",async()=>{
 const w=await world(),{b}=w;await connect(w);const apply=b.api.block;
 const gate=deferred<void>();b.api.block=async()=>{await gate.promise;await apply();throw new ApiError("network",0)};
 realBlock(b);b.close();await settle();gate.resolve();await wait(4);
 expect(b.words()).toContain(BLOCK_UNKNOWN_TEXT);expect(textsOf(box(b)).join("")).toContain("Try again")
});
test("1549 stale hear from previous screen cannot mark next call",async()=>{
 const w=await world(),{a}=w;await connect(w);
 const old=a.notices();a.unmount();a.mount();a.tap('hangup');await next(w);await connect(w);
 press(old,HEAR_LABEL);
 expect([a.lines.at(-1),textsOf(a.notices())]).toEqual(["connected 2",["0:00"]])
});
test("1550 signout while panel is still mounted",async()=>{
 const w=await world(),{a}=w;await connect(w);
 const spy=jest.spyOn(a.api,"consent");a.scope.close();await settle();a.unmount();
 expect(a.mic.tracks[0].live).toBe(false);expect(spy).not.toHaveBeenCalled();
});
test("1542 lost reply, both the safety and panel suggestions visible together",async()=>{
 const w=await world(),{b}=w;await connect(w);const gate=deferred<void>();
 b.api.block=()=>gate.promise;realBlock(b);b.close();await wait(2);gate.reject(Error("lost"));await wait(1);
 expect(findAll(box(b),Button).map(x=>x.props.label)).toContain('Try again');
 expect([b.words(),b.button(),textsOf(box(b))]).toEqual([[BLOCK_UNKNOWN_TEXT],undefined,["We don't know if this person is blocked. Try again."]])
});


test("1803 throwing observer installation must not keep the controller from stopping",async()=>{
 const w=await world(),{b}=w; await connect(w);
 const send=jest.fn(b.api.block);
 Object.defineProperty(b.api,"block",{get:()=>send,set:()=>{throw Error("cannot replace")}});
 const result=await b.block()(A).catch(()=>"rejected");
 expect([b.mic.tracks[0].live,send.mock.calls.length,result]).toEqual([false,1,"ok"]);
});
test("1543 request to a distinct peer must not disable the pair",async()=>{
 const {b}=await world();b.api.block=async()=>{};
 await b.runtime.controller.blockPeer("acct_CCCCCCCCCCCCCCCCCCCCCC");await settle();
 expect([b.words(),b.button()]).toEqual([[READY_TEXT],"Call"]);
});
test("1382 rejected inside refresh immediately",async()=>{
 jest.spyOn(CallController.prototype,"blockPeer").mockRejectedValue(Error("inside"));
 const {a}=await world();const reads=jest.spyOn(a.api,"consent");
 await a.runtime.controller.blockPeer(B);await settle();
 expect(reads).toHaveBeenCalled();expect(a.words()).toEqual([BLOCK_UNKNOWN_TEXT]);
});
test("same turn restore when API throws synchronously",async()=>{
 const w=await world(),{b}=w;await connect(w);
 const send=b.api.block=()=>{throw Error("send")};
 const done=b.block()(A);expect([b.api.block,b.mic.tracks[0].live]).toEqual([send,false]);
 expect(await done).toBe("failed");b.close();await settle();expect(b.words()).toEqual([BLOCK_UNKNOWN_TEXT]);
});
