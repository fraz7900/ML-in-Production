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


beforeEach(()=>{spoken.length=0})
test("unmounted call has no speaker", async()=>{
 const w=world(),app=await w.open()
 await w.ring()
 await app.press("Block")
 await app.close()
 await w.fail(0)
 const whileGone=spoken.slice()
 const rebuilt=await w.open()
 expect(rebuilt.see()).toContain(doubt)
 await rebuilt.close()
 expect({whileGone,onReturn:spoken.slice(whileGone.length)}).toEqual({whileGone:[],onReturn:[]})
})
test("call hides Android tab buttons",async()=>{
 const w=world(),app=await w.open()
 await w.ring()
 const buttons=(n)=>typeof n==="string"||n.props.importantForAccessibility==="no-hide-descendants"?[]:[...(n.props.accessibilityRole==="button"?[text(n)]:[]),...n.children.flatMap(buttons)]
 const exposed=buttons(app.tree())
 await app.close()
 expect(exposed).toContain("Block")
 expect(exposed).not.toContain("Settings")
})
test("inline report does not obscure failed block", async()=>{
 const w=world(),app=await w.open()
 await app.press("Sam")
 await app.press("Block")
 await app.press("Report")
 await w.fail(0)
 expect(app.see()).toContain("Send report")
 expect(app.see()).toContain(doubt)
 expect(spoken).toEqual([doubt])
 await app.close()
})
test("newer message failure survives older success in separate render",async()=>{
 const w=world(),app=await w.open()
 await app.press("Sam")
 await app.press("Report message",0)
 await submit(app)
 await app.press("Report message",1)
 await app.press("Someone under 18")
 await app.press("Send report")
 expect(w.sent.map(r=>r.input.messageId)).toEqual([MSG_1,MSG_2])
 await w.fail(1)
 await w.succeed(0)
 expect(app.see()).toContain("Send report")
 expect(app.see()).not.toContain(THANKS)
 expect(spoken).toEqual(["Can't reach Yaarian. Check your connection."])
 await app.close()
})
test("profile report remains silent under call and stays written",async()=>{
 const w=world(),app=await w.open()
 for(const label of ["Find friends","chess","Browse","Samen · chess"])await app.press(label)
 await submit(app)
 await w.ring()
 await w.fail(0)
 await act(async()=>mockEvent({v:1,type:"call.expired",callId:incoming(new FakeClock()).id}))
 expect(app.see()).not.toContain("Sam is calling you")
 expect(app.see()).toContain("Can't reach Yaarian. Check your connection.")
 expect(spoken).toEqual([])
 await app.close()
})
