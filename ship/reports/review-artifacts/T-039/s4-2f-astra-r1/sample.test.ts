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

import {readSample} from "../../projects/yaarian/apps/mobile/dev/harnessStats";
import {pairPhones} from "../../projects/yaarian/apps/mobile/dev/pairing";
test("closed screen cannot launch another consent read from an old Block",async()=>{
 const w=await setup(),{b}=w;await connect(w);
 const gate=hold();b.api.block=async()=>{await gate.promise;throw Error("offline")};
 const req=b.controller.blockPeer(A);await settle();b.stop();b.scope.close();
 const reader=jest.spyOn(b.api,"getCallConsent");gate.release();await req;await settle();
 expect(reader).not.toHaveBeenCalled();
});
test("an inner error on Block cannot strand Call after a manual End",async()=>{
 const w=await setup(),{a}=w;await connect(w);
 const logs=jest.spyOn(console,"log").mockImplementationOnce(()=>{throw Error("sink")});
 const response=await a.controller.blockPeer(B).catch(()=>"rejected");logs.mockRestore();
 a.end();await settle();a.close();await wait(60);
 expect([response,a.view().canCall,texts(a.tree()).includes(READY_TEXT)]).toEqual(["rejected",true,true]);
});
test("disconnect beats Block event",async()=>{
 const w=await setup(),{a,b}=w;await connect(w);
 const req=b.controller.blockPeer(A);a.rooms[0].emitDisconnected();await req;await settle();
 expect(a.mic.tracks[0].live).toBe(false);
 const status=show(a)?.status;a.close();await wait(3);
 expect([status,a.view().lost,a.view().refused]).toEqual(["The call ended.",false,true]);
});
test("a seven second absence spans a reading, bad stats cannot escape, taps carry the prior c",async()=>{
 const w=await setup(),{a}=w;
 const lines:any[]=[];
 const rep=createReport(l=>lines.push(l),Date.now);
 const stop=rep.watch(a.controller,()=>readSample({room:{engine:{pcManager:{publisher:{getStats:async()=>new Map([["item",{get type(){throw Error("entry")}}]])}}}},track:null}),a.runtime);
 rep.tap("start");rep.tap("call");await connect(w);a.rooms[0].setPeer(false);await wait(7);a.rooms[0].setPeer(true);a.end();await settle();rep.tap("call");stop();
 expect(lines.filter(l=>l.k==="reading").map(l=>[l.s,l.up,l.bytesUp])).toEqual([[5,null,null],[7,null,null]]);
 expect(lines.filter(l=>l.k==="phase").map(l=>l.p)).toEqual(["calling","connecting","connected","ended"]);
 expect(lines.filter(l=>l.k==="tap").map(l=>l.c)).toEqual([null,null,1,1]);
});
test("refusal separated by not warmed up",async()=>{
 let n=0;
 const api={getCatalog:async()=>({interests:[],languages:[]}),saveMyProfile:async()=>{
   if(++n===2)throw new ApiError("not_warmed_up",403);if(n<=3)throw new ApiError("conflict",409)
 },listFriends:async()=>({items:[]}),listFriendRequests:async()=>({items:[]}),discover:async()=>({items:[{accountId:B},{accountId:"third"}]})};
 const work=pairPhones({api:api as never,me:A,requestMicrophone:async()=>"granted",pollMs:1});await wait(1);
 expect(await work).toMatchObject({step:"search",reason:"ambiguous"});
});
test("decline and cancel on the actual overlay model",async()=>{
 const w=await setup(),{a,b}=w;
 for(const p of [b,a]){
  a.panel.call();await settle();
  const [buttonName,status]=p===b?["Decline","The call was declined."]:["Cancel","The call was cancelled."];
  expect(show(p)?.actions.map(x=>x.label)).toContain(buttonName);
  p.end();await settle();for(const side of [a,b]){expect(show(side)?.status).toBe(status);expect(side.mic.tracks).toHaveLength(0);side.close()}await settle();
 }
});
test("expiry and the next attempt on each phone",async()=>{
 const w=await setup(),{a,b}=w;
 a.panel.call();await wait(70);
 for(const p of [a,b]){expect(show(p)).toBeNull();expect(button(p.tree(),"Call again")).toBeDefined()}
 await connect(w);expect(show(a)?.status).toBe("On a call with Your friend");
});

