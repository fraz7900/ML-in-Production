// Reuse the R4 real React world, renderer and deferred transport. See jest.cjs in this folder.
import * as React from "react";
import { act } from "react";

import { ApiError } from "@app/src/api/errors";
import { ApiClient } from "@app/src/api/client";
import { EventBus } from "@app/src/events/bus";
import { SignedInApp } from "@app/src/SignedInApp";
import { SessionScope } from "@app/src/sync/sessionScope";
import { FRIEND, FRIENDSHIP, ME } from "@app/test-support/fixtures";
import { incoming, ringing, FakeClock } from "@app/test-support/callFakes";
import { deferred, sessionOf } from "@app/test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
let mockEvent;
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: opts => {mockEvent=opts.onEvent; return () => undefined} }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createRoot } = require("test-renderer") as { createRoot: () => { render: (e: React.ReactElement) => void; unmount: () => void; container: Node } };
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface Node { type: string; props: Record<string, unknown>; children: (Node | string)[] }
const all = (node: Node | string): Node[] => (typeof node === "string" ? [] : [node, ...node.children.flatMap(all)]);
const text = (node: Node | string): string => (typeof node === "string" ? node : node.children.map(text).join(""));
const lines = (node: Node): string[] => all(node).filter((n) => n.type === "Text").map(text).filter((t) => t !== "");

const KIM = "acct_KKKKKKKKKKKKKKKKKKKKKK";
const KIM_FRIENDSHIP = "frnd_KKKKKKKKKKKKKKKKKKKKKK";
const MSG_1 = "msg_AAAAAAAAAAAAAAAAAAAAAA";
const MSG_2 = "msg_BBBBBBBBBBBBBBBBBBBBBB";
const THANKS = "Thanks, we received your report.";

type Request = { kind: string; input: Record<string, unknown>; reply: ReturnType<typeof deferred<void>> };

function world(overrides: (base: Record<string, unknown>) => object = (base) => base) {
  const sent: Request[] = [];
  const request = (kind: string) => (input: Record<string, unknown>) => {
    const reply = deferred<void>();
    sent.push({ kind, input, reply });
    return reply.promise;
  };
  let friendReads = 0;
  const base = {
    block: request("block"),
    report: request("report"),
    listFriends: async () => {
      friendReads += 1;
      return { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "Sam" }, { id: KIM_FRIENDSHIP, friend: KIM, friendHandle: "Kim" }] };
    },
    listFriendRequests: async () => ({ items: [] }),
    getCatalog: async () => ({ interests: ["chess"], languages: ["en"] }),
    getMyProfile: async () => ({ accountId: ME, handle: "me", languages: ["en"], interests: ["chess"] }),
    listMessages: async () => ({
      items: [
        { id: MSG_1, friendshipId: FRIENDSHIP, from: FRIEND, sender: FRIEND, senderId: FRIEND, text: "first bad message", createdAt: "2026-12-23T10:00:00.000Z", sentAt: "2026-12-23T10:00:00.000Z" },
        { id: MSG_2, friendshipId: FRIENDSHIP, from: FRIEND, sender: FRIEND, senderId: FRIEND, text: "second bad message", createdAt: "2026-12-23T10:01:00.000Z", sentAt: "2026-12-23T10:01:00.000Z" },
      ],
    }),
    discover: async () => ({ items: [{ accountId: FRIEND, handle: "Sam", languages: ["en"], interests: ["chess"] }], nextCursor: null }),
  };
  const scope = new SessionScope({ api: overrides(base) as never, bus: new EventBus() });
  const element = () =>
    React.createElement(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as never }, wsOrigin: "wss://x.example.test", onSignOut: () => undefined, scope, environment: "test" as never });
  const open = async () => {
    const root = createRoot();
    await act(async () => root.render(element()));
    const see = () => lines(root.container);
    /** `nth` counts from the top; without it the last one is pressed. */
    const press = async (label: string, nth = -1) => {
      const target = all(root.container).filter((n) => n.props.accessibilityRole === "button" && text(n) === label).at(nth);
      if (target === undefined) throw new Error(`no button ${label} in ${see().join(" | ")}`);
      const props = target.props as { onPress?: () => void; onClick?: (e: unknown) => void };
      await act(async () => (props.onPress !== undefined ? props.onPress() : props.onClick?.({ stopPropagation: () => undefined })));
    };
    const type = async (value: string) => {
      const field = all(root.container).find((n) => typeof n.props.onChangeText === "function" || typeof n.props.onChange === "function")!;
      const props = field.props as { onChangeText?: (t: string) => void; onChange?: (e: unknown) => void };
      await act(async () => (props.onChangeText !== undefined ? props.onChangeText(value) : props.onChange?.({ nativeEvent: { text: value } })));
    };
    return { see, press, type, tree: () => root.container, close: async () => act(async () => root.unmount()) };
  };
  const fail = async (index: number, error = new ApiError("network", 0)) => act(async () => sent[index]!.reply.reject(error));
  const succeed = async (index: number) => act(async () => sent[index]!.reply.resolve());
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  const ring = async () =>
    act(async () => scope.bus.publish(ringing({ ...incoming(new FakeClock()), createdAt: at(0), ringExpiresAt: at(60_000) } as never) as never));
  return { scope, sent, open, fail, succeed, ring, friendReads: () => friendReads };
}

const say = (title: string, seen: readonly string[]) => process.stdout.write(`\n[${title}]\n   ${seen.join("\n   ")}\n`);
const aboutBlock = (seen: readonly string[]) => seen.filter((line) => /may not be blocked|don't know if/i.test(line));
const aboutReport = (seen: readonly string[]) => seen.filter((line) => /report about .* may not/i.test(line));


async function submit(app, category = "Harassment") {
  await app.press("Report")
  await app.press(category)
  await app.press("Send report")
}
const warning = ["Your report about Sam may not have been sent. Try again."]

import { AccessibilityInfo } from "react-native"
const spoken:string[] = []
jest.spyOn(AccessibilityInfo,"announceForAccessibility").mockImplementation(text=>{spoken.push(text)})
jest.spyOn(AccessibilityInfo,"announceForAccessibilityWithOptions").mockImplementation(text=>{spoken.push(text)})
const doubt="We don't know if this person is blocked. Please try again."


import {AppState, Platform} from "react-native"
import {CALL_B,callEvent} from "@app/test-support/callFakes"
beforeEach(()=>{spoken.length=0})
const kim=async()=>{const now=Date.now()
 await act(async()=>mockEvent(ringing(incoming(new FakeClock(),{id:CALL_B,caller:KIM,friendshipId:KIM_FRIENDSHIP,createdAt:new Date(now).toISOString(),ringExpiresAt:new Date(now+60000).toISOString()}))))}
for(const os of ["ios","android"]) {
 test(os+" retry once",async()=>{
 const prop=jest.replaceProperty(Platform,"OS",os)
 try{
 const w=world(),app=await w.open()
 await w.ring()
 for(let i=0;i<3;i++){
 await app.press("Block")
 await w.fail(i)
 expect(app.see()).toContain(doubt)
 expect(spoken).toEqual(Array(i+1).fill(doubt))
 expect(all(app.tree()).filter(n=>n.props.accessibilityLiveRegion==="polite").map(text)).not.toContain(doubt)
 }
 await app.close()
 }finally{prop.restore()}
 })
}
test("old failure after a different call failed",async()=>{
 const w=world(),app=await w.open()
 await w.ring()
 await app.press("Block")
 await app.press("Close")
 await kim()
 expect(app.see()).toContain("Kim is calling you")
 await app.press("Block")
 expect(w.sent.map(r=>r.input.accountId)).toEqual([FRIEND,KIM])
 await w.fail(1)
 const initial=spoken.slice()
 await w.fail(0)
 say("old failure",app.see())
 expect(app.see()).toContain("We don't know if Sam is blocked. Try again.")
 await app.close()
 expect(spoken).toEqual(initial)
})
for (const surface of ["chat","call"]) test("background "+surface,async()=>{
 const observers=new Set()
 const original=AppState.addEventListener
 AppState.addEventListener=(kind,fn)=>{
 if(kind==="change") observers.add(fn)
 return {remove:()=>observers.delete(fn)}
 }
 const set=async s=>act(async()=>{AppState.currentState=s;for(const fn of observers)fn(s)})
 try{
 await set("active")
 const w=world(),app=await w.open()
 if(surface==="chat")await app.press("Sam")
 else await w.ring()
 await app.press("Block")
 expect(observers.size).toBeGreaterThan(0)
 await set("background")
 await w.fail(0)
 const background=[...spoken]
 expect(app.see()).toContain(doubt)
 await set("active")
 expect(app.see()).toContain(doubt)
 await app.close()
 expect({background,resumed:spoken.slice(background.length)}).toEqual({background:[],resumed:[]})
 }finally{AppState.addEventListener=original}
})
test("covered failure and expired ring, inline report open",async()=>{
 const w=world(),app=await w.open()
 await app.press("Sam")
 await app.press("Block")
 await app.press("Report")
 expect(app.see()).toContain("Send report")
 await kim()
 await w.fail(0)
 expect(spoken).toEqual([])
 const hidden=all(app.tree()).find(n=>n.props.importantForAccessibility==="no-hide-descendants" && n.props.accessibilityElementsHidden)
 expect(lines(hidden)).toContain(doubt)
 await act(async()=>mockEvent(callEvent("call.expired",CALL_B)))
 expect(app.see()).not.toContain("Kim is calling you")
 expect(app.see()).toContain(doubt)
 expect(spoken).toEqual([])
 await app.press("Block")
 await w.fail(1)
 expect(spoken).toEqual([doubt])
 await app.close()
})
test("dismissed call report settles over chat",async()=>{
 const w=world(),app=await w.open()
 await app.press("Sam")
 await kim()
 await submit(app)
 await act(async()=>mockEvent(callEvent("call.expired",CALL_B)))
 expect(app.see()).not.toContain("Kim is calling you")
 await w.succeed(0)
 expect(spoken).toEqual([])
 expect(app.see()).not.toContain(THANKS)
 await app.close()
})
