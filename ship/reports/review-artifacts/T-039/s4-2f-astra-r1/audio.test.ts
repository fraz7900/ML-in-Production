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

const stopped=(p:Phone,id=0)=>{
 expect(p.mic.tracks[id].live).toBe(false);
 const i=p.log.indexOf("track:stop:t"+(id+1));
 expect(i).toBeGreaterThanOrEqual(0);
 expect(p.log.indexOf("room:disconnect",i)).toBeGreaterThan(i);
};
test.each(["a","b"])("End on %s, stop first on both",async side=>{
 const w=await setup();await connect(w);
 w[side].end();stopped(w[side]);await settle();
 for(const p of [w.a,w.b]){stopped(p);expect(show(p)?.status).toBe("The call ended.")}
});
test("A End, second call, B Block, both hearing confirmations, two real controllers",async()=>{
 const w=await setup(),{a,b}=w;
 const both=[a,b];
 const notices=both.map(p=>mountShimmed(CallNotices,{panel:p.panel,runtime:p.runtime,scope:p.scope}));
 const logs=jest.spyOn(console,"log").mockImplementation(()=>{});
 expect(button(a.tree(),"Call")).toBeDefined();
 press(a.tree(),"Call");expect(show(a)?.status).toBe("Calling…");await settle();
 expect(show(a)?.status).toBe("Ringing Your friend…");expect(show(b)?.status).toBe("Your friend is calling you");
 b.accept();expect(show(b)?.status).toBe("Connecting…");await wait(1);
 for(const p of both){expect(show(p)?.status).toBe("Waiting for Your friend…");p.rooms[0].setPeer(true)}
 await wait(10);
 for(const p of both){expect(show(p)?.status).toBe("On a call with Your friend");expect(show(p)?.actions[0].label).toBe("End call")}
 for(const n of notices)press(n.render(),HEAR_LABEL);
 await wait(229);for(const n of notices)expect(button(n.render(),HEAR_LABEL)).toBeUndefined();
 await wait(1);for(const n of notices)press(n.render(),HEAR_LABEL);
 await wait(70);
 for(const p of both)expect(p.view()).toMatchObject({seconds:310,heard:true,askAgain:false});
 a.end();await settle();
 for(const p of both){stopped(p);expect(show(p)?.status).toBe("The call ended.");p.close()}
 await settle();for(const p of both)expect(button(p.tree(),"Call again")).toBeDefined();
 await connect(w);for(const p of both)expect(p.view().heard).toBe(false);
 const pending=b.controller.blockPeer(A);stopped(b,1);await pending;await settle();
 expect(show(b)?.status).toBe("This call can't continue.");expect(show(a)?.status).toBe("The call ended.");
 for(const p of both){stopped(p,1);p.close()}
 await settle();for(const p of both)expect(texts(p.tree())).toContain(REFUSED_TEXT);
 const lines=logs.mock.calls.map(([s])=>JSON.parse(s.slice(10)));logs.mockRestore();
 expect(lines.filter(l=>l.b==="hear")).toHaveLength(4);
 expect(lines.filter(l=>l.b==="block")).toHaveLength(1);
});
test("lost media with reachable server stops both tracks",async()=>{
 const w=await setup();await connect(w);w.a.rooms[0].emitDisconnected();await settle();
 for(const p of [w.a,w.b])stopped(p);
});
test.each(["disconnect","end","block"])("no REST path on A at %s: table's wait on B",async mode=>{
 const w=await setup(),{a,b}=w;await connect(w);
 a.api.send=async()=>{throw new ApiError("network",0)};
 a.api.block=async()=>{throw new ApiError("network",0)};
 if(mode==="disconnect")a.rooms[0].emitDisconnected();else if(mode==="end")a.end();else await a.controller.blockPeer(B);
 stopped(a); b.rooms[0].setPeer(false);
 await wait(6);
 const atSix=[show(b)?.status,b.mic.tracks[0].live,show(b)?.actions[0]?.label];
 await wait(90);
 const at96=[show(b)?.status,b.mic.tracks[0].live];
 b.end();stopped(b);
 expect([atSix,at96]).toEqual([["The call ended.",false,"Close"],["The call ended.",false]]);
});
test("app state alone does not dispose a call, scope close does",async()=>{
 const w=await setup(),{a}=w;await connect(w);
 let change!: (s:string)=>void;
 const cleanup=watchForeground({addEventListener:(_,fn)=>{change=fn;return {remove(){}}}},()=>a.controller.refresh());
 change("background");await wait(12);expect(a.mic.tracks[0].live).toBe(true);
 change("active");await settle();a.scope.close();stopped(a);cleanup();
});
test("End before permission comes back",async()=>{
 const w=await setup(),{a}=w;a.mic.holdPermission=true;await connect(w);
 expect(a.mic.pendingPermission).not.toBeNull();a.end();a.mic.pendingPermission!.resolve("granted");
 await wait(6);expect(a.mic.acquires).toHaveLength(0);stopped(w.b);
});
test("disconnect from room deletion before remote End event",async()=>{
 const w=await setup(),{a,b}=w;await connect(w);
 a.end();b.rooms[0].emitDisconnected();await settle();
 stopped(a);stopped(b);expect(show(b)?.status).toBe("The call ended.");
});
test("close before failed block answer plus no consent read",async()=>{
 const w=await setup(),{b}=w;await connect(w);
 b.api.block=async()=>{throw Error("no reply")};
 b.api.getCallConsent=async()=>{throw new ApiError("network",0)};
 const request=b.controller.blockPeer(A);b.close();expect(await request).toBe("failed");
 await wait(20);expect(texts(b.tree())).not.toContain(REFUSED_TEXT);
});
test("error on the Block result cannot freeze the panel",async()=>{
 const w=await setup(),{a}=w;await connect(w);
 const gate=hold(),block=a.api.block;a.api.block=()=>gate.promise.then(block);
 const req=a.controller.blockPeer(B);a.close();await wait(2);stopped(a);
 const logs=jest.spyOn(console,"log").mockImplementationOnce(()=>{throw Error("log")});
 const status=req.catch(()=>"rejected");gate.release();const result=await status;logs.mockRestore();
 await wait(31);expect([result,a.view().refused]).toEqual(["ok",true]);
});
test("End with a one-shot writer failure",async()=>{
 const w=await setup(),{a}=w;await connect(w);
 const logs=jest.spyOn(console,"log").mockImplementationOnce(()=>{throw Error("log")});
 try{a.end()}catch{}logs.mockRestore();await wait(6);
 expect([a.state().phase,a.mic.tracks[0].live]).toEqual(["ended",false]);
});

