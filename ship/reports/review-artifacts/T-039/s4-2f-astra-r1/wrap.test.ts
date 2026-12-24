/** T-039 S4.2a: two test phones with the app's real call runtime and fake native parts, against a small fake server. */
import type { AccountId, Call, ServerEvent } from "@yaarian/shared";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { createCallPanel } from "../../projects/yaarian/apps/mobile/dev/callPanel";
import { createLineWriter } from "../../projects/yaarian/apps/mobile/dev/harnessLine";
import { createReport } from "../../projects/yaarian/apps/mobile/dev/harnessReport";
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
    const stop = () => {};
    const { controller } = runtime;
    return {
      api, friendship, panel, controller, rooms, mic, scope, runtime, stop, log, native, bus,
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


import {ApiClient} from "../../projects/yaarian/apps/mobile/src/api/client";
import {safetyOutboxFor} from "../../projects/yaarian/apps/mobile/src/viewmodel/safetyOutbox";
import {CallControls,READY_TEXT,REFUSED_TEXT} from "../../projects/yaarian/apps/mobile/dev/HarnessCall";
import {callOverlayModel} from "../../projects/yaarian/apps/mobile/src/viewmodel/callUi";
import {watchForeground} from "../../projects/yaarian/apps/mobile/src/calls/refreshTriggers";
type Phone=Awaited<ReturnType<typeof world>>["a"];
const show=(a:Phone)=>callOverlayModel(a.state(),{peerLabel:"Your friend",acceptEnabled:true});
const mount=(a:Phone)=>{
 const screen=mountShimmed(HarnessCall,{scope:a.scope,session:{accountId:A,sessionToken:"test"},native:a.native,api:a.api,environment:"test",wsOrigin:"ws://127.0.0.1:3000",friendship:a.friendship} as never);
 const props=findAll(screen.render(),node=>node.type===CallControls)[0].props as any;
 const controls=mountShimmed(CallControls,props);
 const panel=props.panel;
 return {panel,view:panel.getSnapshot,tree:controls.render,stop:screen.unmount};
};
async function setup(){
 const w=await world();
 const a=Object.assign(w.a,mount(w.a));
 const b=Object.assign(w.b,mount(w.b));
 await settle();
 return {a,b};
}
const hold=()=>{
 let release!:()=>void;
 const promise=new Promise<void>(resolve=>release=resolve);
 return {promise,release};
};

test("cleanup, normal second call and finish",async()=>{
 const w=await world(), {a,b}=w;
 const originals=[a.controller.blockPeer,a.controller.accept,a.controller.hangUp,a.runtime.finish];
 const first=mount(a); first.stop();
 expect([a.controller.blockPeer,a.controller.accept,a.controller.hangUp,a.runtime.finish]).toEqual(originals);
 Object.assign(a,mount(a)); Object.assign(b,mount(b)); await settle();
 const logs=jest.spyOn(console,"log").mockImplementation(()=>{});
 await connect(w); a.end(); await settle(); a.close(); b.close(); await settle();
 await connect(w); await a.runtime.finish(); await settle();
 expect(a.mic.tracks.map(t=>t.live)).toEqual([false,false]);
 expect(logs.mock.calls.filter(([s])=>s.includes('"b":"end"'))).toHaveLength(1);
 logs.mockRestore();
});
test("1141 delayed Block and a screen rebuilt with the same runtime",async()=>{
 const w=await setup(), {a,b}=w; await connect(w);
 const real=b.api.block, gate=hold();
 b.api.block=()=>gate.promise.then(real);
 const result=b.controller.blockPeer(A); b.close(); await wait(0.2);
 expect(b.view().canCall).toBe(false);
 b.stop(); await wait(0.3);
 const replacement=mount(b); await wait(2);
 const during=replacement.view().canCall;
 gate.release(); expect(await result).toBe("ok"); await settle();
 const after=replacement.view().canCall;
 await wait(4);
 expect([during,after,replacement.view().canCall]).toEqual([false,false,false]);
});
test("1141 while waiting, the words do not say Ready or final refusal",async()=>{
 const w=await setup(), {b}=w; await connect(w);
 const gate=hold(); b.api.block=()=>gate.promise;
 const request=b.controller.blockPeer(A); b.close();
 const early=texts(b.tree()); await wait(2);
 const later=texts(b.tree());
 expect(b.view().canCall).toBe(false);
 gate.release();await request;
 expect([early.includes(REFUSED_TEXT),later.includes(READY_TEXT)]).toEqual([false,false]);
});
test("1141 failed Block calls again only after an independent new yes",async()=>{
 const w=await setup(), {b}=w; await connect(w);
 const gate=hold(), answer=hold();
 b.api.block=async()=>{await gate.promise; throw Error("offline")};
 const request=b.controller.blockPeer(A); b.close(); await wait(4);
 const yes=b.api.getCallConsent; b.api.getCallConsent=()=>answer.promise.then(yes);
 expect(b.view().canCall).toBe(false);
 gate.release();expect(await request).toBe("failed");await settle();
 expect(b.view().canCall).toBe(false);
 answer.release();await settle();expect(b.view().canCall).toBe(true);
});
test("1141 real client timeout, late success during an older poll",async()=>{
 const w=await setup(),{b}=w;await connect(w);
 const gate=hold(),stale=hold();
 const api=new ApiClient({baseUrl:"http://127.0.0.1:3000",getToken:()=>"test",fetchImpl:async()=>{await gate.promise;return {status:204,ok:true} as Response}});
 const sent=jest.fn();api.lateSuccess.add(sent);
 Object.assign(b.api,{lateSuccess:api.lateSuccess});
 const box=safetyOutboxFor(b.scope)!;
 const observed=jest.fn();box.onSent(observed);
 b.api.block=()=>api.block({accountId:A});
 const done=b.controller.blockPeer(A);b.close();await wait(30.1);
 expect(await done).toBe("failed");
 const yes=await b.api.getCallConsent();
 const older=jest.spyOn(b.api,"getCallConsent").mockImplementationOnce(()=>stale.promise.then(()=>yes));
 await wait(3);expect(older).toHaveBeenCalledTimes(1);
 older.mockImplementation(async()=>{throw new ApiError("network",0)});
 gate.release();b.bus.publish({type:"block.applied",accountId:A} as never);await settle();
 expect(sent).toHaveBeenCalledTimes(1);
 expect(observed).toHaveBeenCalledTimes(1);
 stale.release();await wait(6);
 expect(b.view().canCall).toBe(false);
});
test("1144 real client abort and retry",async()=>{
 const {a}=await world();let sent=0,aborted=0;
 const api=new ApiClient({baseUrl:"http://127.0.0.1:3000",getToken:()=>"test",fetchImpl:async(url,opts)=>{
  if(++sent===1)await new Promise<void>((_,reject)=>opts!.signal!.addEventListener("abort",()=>{aborted++;reject(Error())}));
  return {status:200,ok:true,text:async()=>JSON.stringify(await a.api.getCallConsent())} as Response;
 }});
 const panel=createCallPanel({runtime:a.runtime,api,friendship:a.friendship}); const stop=panel.start();
 await wait(14.9);expect([sent,aborted]).toEqual([1,0]);await wait(3.3);
 expect([sent,aborted,panel.getSnapshot().canCall]).toEqual([3,1,true]); stop();
});
test("1144 screen replacement cancels the old read",async()=>{
 const {a}=await world();const signals:AbortSignal[]=[];
 a.api.send=async spec=>{signals.push(spec.signal!);return new Promise(()=>{})};
 const first=mount(a);await wait(2);first.stop();const second=mount(a);await settle();
 expect(signals.filter(s=>!s.aborted)).toHaveLength(1);
 second.stop();
});
test("one number and one clock across short remount",async()=>{
 const logs=jest.spyOn(console,"log").mockImplementation(()=>{});
 const w=await setup(), {a}=w; await connect(w);await wait(10);a.panel.heard();a.stop();await wait(0.4);
 const next=mount(a);await wait(2);
 const phases=logs.mock.calls.filter(([s])=>s.includes('"p":"connected"')).length;
 logs.mockRestore();
 expect([phases,next.view().seconds,next.view().heard,a.mic.tracks[0].live]).toEqual([2,12,true,true]);
});
test("inner rejection due to a failing log sink",async()=>{
 const w=await setup(), {a}=w; await connect(w);
 const logs=jest.spyOn(console,"log").mockImplementationOnce(()=>{throw new Error("sink")});
 const answer=await a.controller.blockPeer(B).catch(()=>"rejected");
 logs.mockRestore();await wait(35);
 expect([answer,a.mic.tracks[0].live,a.state().phase]).toEqual(["ok",false,"ended"]);
});

