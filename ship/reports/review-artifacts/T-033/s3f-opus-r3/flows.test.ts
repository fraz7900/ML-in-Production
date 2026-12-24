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
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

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

import { AccessibilityInfo, Platform, StyleSheet } from "react-native";
const doubt="We don't know if this person is blocked. Please try again.";
const offline="Can't reach Yaarian. Check your connection.";
const post=jest.spyOn(AccessibilityInfo,"announceForAccessibility").mockImplementation(()=>{});
const options=jest.spyOn(AccessibilityInfo,"announceForAccessibilityWithOptions").mockImplementation(()=>{});
beforeEach(()=>{ post.mockClear();options.mockClear() })
const enter=async (app,screen)=>{
 for(const label of screen==="chat"?["Sam"]:["Find friends","chess","Browse","Samen · chess"])await app.press(label)
};
for (const screen of ["chat","profile"]) for(const blockFirst of [false,true]) for(const replyFirst of [false,true]) for(const reportOk of [false,true]){
 test([screen,blockFirst,replyFirst,reportOk].join(" "),async()=>{
 const w=world(), app=await w.open()
 await enter(app,screen)
 if(blockFirst)await app.press("Block")
 await submit(app)
 if(!blockFirst)await app.press("Block")
 const b=Number(!blockFirst),r=1-b
 expect(w.sent[b].kind).toBe("block")
 await act(async()=>{
 for(const index of replyFirst?[b,r]:[r,b]) {
 if(index===r&&reportOk)w.sent[index].reply.resolve()
 else w.sent[index].reply.reject(new ApiError("network",0))
 }
 })
 const report=reportOk?THANKS:offline
 expect(app.see().filter(x=>x===doubt||x===report)).toEqual([doubt,report])
 await app.press("Block")
 expect(app.see()).toContain(report)
 await w.succeed(2)
 expect(app.see()).not.toContain("Back")
 expect(aboutBlock(app.see())).toEqual([])
 expect(aboutReport(app.see())).toEqual(reportOk?[]:warning)
 await app.close()
 })
}
test("first block failure on a call is announced",async()=>{
 const w=world(),app=await w.open()
 await w.ring()
 await app.press("Block")
 await w.fail(0)
 say("first call block failure",app.see())
 expect(app.see()).toContain(doubt)
 expect([...post.mock.calls,...options.mock.calls].map(a=>a[0])).toContain(doubt)
 await app.close()
})
test("two announcements on iOS preserve the block warning",async()=>{
 const w=world(),app=await w.open()
 await app.press("Sam")
 await submit(app)
 await app.press("Block")
 await act(async()=>{
   w.sent[1].reply.reject(new ApiError("network",0))
   for(let i=0;i<20;i++)await Promise.resolve()
   w.sent[0].reply.resolve()
 })
 expect(Platform.OS).toBe("ios")
 expect(app.see()).toEqual(expect.arrayContaining([doubt,THANKS]))
 say("plain iOS announcements",post.mock.calls.map(a=>a[0]))
 expect(options.mock.calls).toContainEqual([THANKS,{queue:true}])
 await app.close()
})
test("old success cannot thank for a failed different message",async()=>{
 const w=world(),app=await w.open()
 await app.press("Sam")
 await app.press("Report message",0)
 await submit(app)
 await app.press("Report message",1)
 await app.press("Someone under 18")
 await app.press("Send report")
 expect(w.sent.map(r=>r.input.messageId)).toEqual([MSG_1,MSG_2])
 await act(async()=>{
   w.sent[1].reply.reject(new ApiError("network",0))
   w.sent[0].reply.resolve()
 })
 say("latest report failed",app.see())
 const seen=app.see()
 await app.press("Back")
 expect(aboutReport(app.see())).toEqual(warning)
 await app.press("Try again")
 expect(w.sent[2].input).toEqual(w.sent[1].input)
 expect(seen).toContain(offline)
 await app.close()
})
test("real call retry and report both visible",async()=>{
 const w=world(),app=await w.open()
 await w.ring()
 await app.press("Block")
 await w.fail(0)
 await submit(app)
 await app.press("Block")
 await w.fail(2)
 await w.succeed(1)
 say("second call block failure",app.see())
 expect(app.see()).toEqual(expect.arrayContaining([doubt,THANKS]))
 await app.close()
})
test("applied in chat, refusal later",async()=>{
 const w=world(),app=await w.open()
 await app.press("Sam")
 await app.press("Block")
 await act(async()=>w.scope.bus.publish({type:"block.applied",accountId:FRIEND}))
 await w.fail(0)
 expect(aboutBlock(app.see())).toEqual([])
 expect(app.see()).not.toContain("Back")
 expect(post.mock.calls.flat()).not.toContain(doubt)
 await app.close()
})
