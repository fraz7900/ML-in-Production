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
async function world(order: "event" | "room" = "event", shared?: any) {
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
    const report = createReport(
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
    const props = { api: api as never, session, scope, wsOrigin: "ws://127.0.0.1:3000", environment: "test" as const, native, friendship, report: me===A && shared ? shared : report };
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
      unmount: () => {parts.layer.unmount();parts.screen.unmount()},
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
test("tap through safety panel with line, read and subscription failures",async()=>{
 const w=await world(), {a,b}=w;
 for(const phone of [a,b]){
   phone.broken.writer=true;
   phone.panel().subscribe(()=>{throw Error('observer')});
   phone.props.native.probed=()=>{throw Error('read')};
 }
 await connect(w); await wait(5);
 expect(a.mic.tracks[0].live).toBe(true);a.tap("hangup");
 expect(a.mic.tracks[0].live).toBe(false);
 await next(w);await connect(w);
 const sent=jest.spyOn(b.api,'block');
 realBlock(b);
 expect([sent.mock.calls.length,b.mic.tracks.at(-1).live]).toEqual([1,false]);
 await next(w);expect(b.words()).toContain(REFUSED_TEXT)
});
test("1541 a remounted parent supplies a fresh probe",async()=>{
 const w=await world(),{a}=w;await connect(w);await wait(5);
 expect(a.readings[0].mic).toBe(true);
 a.unmount();await wait(.2);
 a.props.native={...a.props.native,probed:()=>({track:null,room:null})};
 a.mount();await wait(6);a.tap('hangup');await next(w);
 await connect(w);await wait(6);expect(a.mic.tracks.at(-1).live).toBe(true);
 expect(a.readings.map(x=>[x.c,x.mic])).toEqual([[1,true],[1,true],[1,false],[2,true]]);
});
test("1542 late success only, real answer limit and fresh mutual read",async()=>{
 const w=await world(),{b}=w;await connect(w);
 const gate=deferred<void>(),client=new ApiClient({baseUrl:"http://127.0.0.1:3000",getToken:()=>"test",fetchImpl:async()=>{await gate.promise;return {status:204,ok:true} as Response}});
 client.lateSuccess.add(req=>b.api.lateSuccess.forEach(fn=>fn(req)));
 b.api.block=()=>client.block({accountId:A});
 realBlock(b);b.close();await wait(29);
 expect(b.words()).toContain(BLOCKING_TEXT);
 await wait(2);const after=[b.words(),b.button(),textsOf(box(b))];
 gate.resolve();await settle();expect(b.words()).toContain(REFUSED_TEXT);
 expect(b.lines.filter(x=>x.startsWith('blocked'))).toEqual(['blocked 1']);
 expect(after[0]).not.toContain(BLOCK_MISSED_TEXT)
});
test("1543 late confirmation for another account",async()=>{
 const {a}=await world();const before=a.button();
 mockSockets.get(A)!({type:'block.applied',accountId:'acct_CCCCCCCCCCCCCCCCCCCCCC'} as never);
 await wait(7);expect([before,a.button()]).toEqual(['Call','Call'])
});
test("1544 a screen taken away starts no call after confirmed block",async()=>{
 const {a}=await world();const saved=a.retained();a.unmount();a.mount();await settle();
 mockSockets.get(A)!({type:"block.applied",accountId:B} as never);await settle();
 expect(a.button()).toBe(undefined);saved();expect(a.runtime.controller.snapshot().phase).toBe("idle");
});
test("rebuild during ringing, connecting and ended",async()=>{
 const w=await world(),{a,b,rooms}=w;
 a.call();a.unmount();a.mount();await settle();b.unmount();b.mount();b.tap("accept");b.unmount();b.mount();
 await wait(1);for(const id of [A,B])rooms.get(id)!.at(-1)!.setPeer(true);await wait(1);
 a.tap("hangup");await settle();b.unmount();b.mount();await next(w);
 expect(b.lines).toEqual(['ringing 1','tap accept 1','connecting 1','connected 1','ended 1 remote','reading 1 1']);
 expect(b.button()).toBe("Call again");
});
test("signout and new scope do not share block, clock, hear or pending work",async()=>{
 const w=await world();await connect(w);press(w.a.notices(),HEAR_LABEL);
 const hold=deferred<void>();w.a.api.block=()=>hold.promise;realBlock(w.a);w.a.unmount();w.a.scope.close();
 const w2=await world();hold.resolve();await settle();expect(w2.a.button()).toBe('Call');
 await connect(w2);expect(textsOf(w2.a.notices())).toEqual(['0:00']);await w2.a.runtime.finish();expect(w2.a.mic.tracks[0].live).toBe(false)
});
test("1545 final reading and elapsed time after delayed remount",async()=>{
 const w=await world(),{a}=w;await connect(w);await wait(3);appState.currentState="background";
 a.unmount();expect(a.mic.tracks[0].live).toBe(false);await wait(60);
 a.mount();await settle();expect(a.lines.slice(-2)).toEqual(['ended 1 local','reading 1 3'])
});
test("1546 periodic cadence lost on quick remount",async()=>{
 const w=await world(),{a}=w;await connect(w);
 await wait(4.8);a.unmount();await wait(.1);a.mount();await wait(5.2);
 expect(a.readings.map(r=>r.s)).toEqual([5,10])
});


async function slowFirst() {
 const w=await world(), {a,b}=w; await connect(w);
 const gate=deferred<void>();
 const client=new ApiClient({baseUrl:"http://127.0.0.1:3000",getToken:()=>"test",fetchImpl:async()=>{await gate.promise; return {status:204,ok:true} as Response}});
 client.lateSuccess.add(req=>b.api.lateSuccess.forEach(fn=>fn(req)));
 b.api.block=()=>client.block({accountId:A});
 realBlock(b);b.close();a.tap("hangup");await next(w);await wait(30);
 expect(b.words()).toContain(BLOCK_UNKNOWN_TEXT);
 expect(textsOf(box(b)).join("")).toContain("Try again");
 return {...w, gate};
}
test("1801 incoming ring and cancellation cannot settle the timed out write", async()=>{
 const {a,b,gate}=await slowFirst();
 a.call();await settle();a.tap("cancel");await next({a,b} as World);
 const before=[b.words(),b.button(),textsOf(box(b))];
 gate.resolve();await settle();
 expect(b.lines).toContain("blocked 1");
 expect(before.slice(0,2)).toEqual([[BLOCK_UNKNOWN_TEXT],undefined]);
});
test("1802 slow first success, second call refused, phase must name call 1",async()=>{
 const w=await slowFirst(),{a,b,gate}=w;
 await connect(w);
 b.api.block=async()=>{throw new ApiError("rate_limited",429)};
 realBlock(b);await settle();b.close();a.tap("hangup");await next(w);
 const before=[b.words(),b.button()];
 gate.resolve();await settle();
 expect([before,b.lines.filter(x=>x.startsWith("blocked"))]).toEqual([[[BLOCK_UNKNOWN_TEXT],undefined],["blocked 1"]]);
});
test("1803 nonwritable api method, controller must still stop immediately",async()=>{
 const w=await world(),{b}=w; await connect(w);
 const send=jest.fn(b.api.block);Object.defineProperty(b.api,"block",{value:send,writable:false});
 realBlock(b);await settle();
 expect([b.mic.tracks[0].live,send.mock.calls.length]).toEqual([false,1]);
});
test("1804 old final reading after signout and second session",async()=>{
 const lines:any[]=[];const shared=createReport(fields=>lines.push(fields),Date.now);
 const first=await world("event",shared);await connect(first);
 const gate=deferred<any>();
 first.a.props.native.probed=()=>({track:first.a.mic.tracks[0],room:{engine:{pcManager:{publisher:{getStats:()=>gate.promise}}}}} as never);
 await first.a.scope.drain();expect(first.a.mic.tracks[0].live).toBe(false);
 first.a.unmount();first.b.unmount();first.b.scope.close();
 const second=await world("event",shared);await connect(second);
 expect(lines.at(-1)).toMatchObject({p:"connected",c:2});
 gate.resolve(new Map());await settle();expect(lines.at(-1)).toMatchObject({p:"connected",c:2});
});
test("1805 report already sent once, failed anew, remains on refusal",async()=>{
 const {b}=await world(),out=safetyOutboxFor(b.scope)!;
 const req={kind:"report",report:{targetAccountId:A,context:"call",category:"other",callId:CALL_ID}} as never;
 out.sent(req);out.keep(req,null,out.started(req));expect(out.getSnapshot()).toHaveLength(1);
 b.api.block=async()=>{throw new ApiError("rate_limited",429)};
 await b.runtime.controller.blockPeer(A);
 out.keep({kind:"block",accountId:A},null);
 expect(out.getSnapshot().flatMap(p=>p.requests)).toEqual([req]);
});
test("1522 1548 1523 failure then close without box, reconnect, confirmation",async()=>{
 const w=await world(),{a,b}=w;await connect(w);
 const consent=b.api.consent;
 b.api.block=async()=>{throw new ApiError("network",0)};
 b.api.consent=async()=>{throw new ApiError("network",0)};
 realBlock(b);await settle();b.close();await wait(15);
 expect(b.words()[0]).toMatch(/Check the cable/);
 expect(a.mic.tracks[0].live).toBe(true);a.tap("hangup");await next(w);
 b.api.consent=consent;await wait(5);
 expect([b.words(),textsOf(box(b)).join("")]).toEqual([[BLOCK_UNKNOWN_TEXT],""]);
 mockSockets.get(B)!({type:"block.applied",accountId:A} as never);await settle();
 expect(b.words()).toContain(REFUSED_TEXT);
});
test("1549 same panel different call, 1547 and 1550 cleanup",async()=>{
 const w=await world(),{a,b}=w;await connect(w);const old=a.notices();a.tap("hangup");await next(w);await connect(w);
 a.took();press(old,HEAR_LABEL);expect(a.took()).toEqual([]);
 const read=jest.spyOn(a.api,"consent");const pending=deferred<void>();a.api.block=()=>pending.promise;
 realBlock(a);await settle();read.mockClear();a.scope.close();a.took();pending.resolve();await wait(10);
 expect([read.mock.calls.length,a.took(),a.api.lateSuccess.size]).toEqual([0,[],0]);
 a.unmount();b.unmount();b.scope.close();await wait(40);expect(jest.getTimerCount()).toBe(0);
});
test("1521 retry refusal after unknown, preserving original and restoring API",async()=>{
 const {b,gate}=await slowFirst();const fn=b.api.block=async()=>{throw new ApiError("rate_limited",429)};
 press(box(b),"Try again");expect(b.api.block).toBe(fn);await settle();
 expect([b.words(),b.button()]).toEqual([[BLOCK_UNKNOWN_TEXT],undefined]);
 gate.resolve();await settle();expect([b.words(),textsOf(box(b)).join("")]).toEqual([[REFUSED_TEXT],""]);
});
