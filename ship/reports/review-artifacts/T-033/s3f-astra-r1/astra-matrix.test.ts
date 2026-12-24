// Real React world from R4. Two simultaneous submissions. Vary leave point, answer order and outcome.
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


import { SafetyOutbox } from "@app/src/viewmodel/safetyOutbox"
for(const kind of ["messages","genericThenMessage","profileThenMessage","blockAndReport","calls"]) for(const reverse of [false,true]) for(const mask of [0,1,2,3]) for(const leave of [0,1,2]){
 test([kind,reverse,mask,leave].join(" "),async()=>{
  const order=reverse?[1,0]:[0,1]
  const failed=i=>!!(mask&(1<<i))
  if(kind==="calls"){
   const sent=[]
   const outbox=new SafetyOutbox({report:async body=>{sent.push(body)}},new EventBus())
   const reports=["A","B"].map((c,i)=>({kind:"report",report:{targetAccountId:FRIEND,context:"call",category:i?"hate":"harassment",callId:"call_"+c.repeat(22)}}))
   const start=reports.map(r=>outbox.started(r))
   for(let j=0;j<=2;j++){
    if(j===leave)outbox.gone("call")
    if(j===2)break
    const i=order[j], r=reports[i]
    if(!failed(i))outbox.sent(r)
    else if(j>=leave)outbox.keep(r,"Sam",start[i])
    else outbox.show(r,"Sam",start[i],"call")
   }
   await outbox.retry(FRIEND)
   expect(sent).toEqual(order.filter(failed).map(i=>reports[i].report))
   expect(outbox.getSnapshot()).toHaveLength(0)
   return
  }
  const w=world(),app=await w.open()
  const press=app.press
  if(kind==="profileThenMessage"){
    for(const l of ["Find friends","chess","Browse","Samen · chess"])await press(l)
  }else await press("Sam")
  if(kind==="messages")await press("Report message",0)
  if(kind==="blockAndReport")await press("Block")
  else for(const l of ["Report","Someone under 18","Send report"])await press(l)
  if(kind==="profileThenMessage")for(const l of ["Friends","Sam"])await press(l)
  await press("Report message",1)
  if(kind==="profileThenMessage"||kind==="blockAndReport")await press("Report")
  await press("Spam or scam")
  await press("Send report")
  expect(w.sent).toHaveLength(2)
  expect(w.sent[1].input).toEqual({targetAccountId:FRIEND,context:"chat",category:"spam_or_scam",messageId:MSG_2})
  if(kind==="blockAndReport")expect(w.sent[0].kind).toBe("block")
  else expect(w.sent[0].input).toEqual({targetAccountId:FRIEND,context:kind==="profileThenMessage"?"profile":"chat",category:"minor_safety",...(kind==="messages"?{messageId:MSG_1}:{})})
  for(let j=0;j<=2;j++){
   if(j===leave && app.see().includes("Back"))await press("Back")
   if(j===2)break
   const i=order[j]
   if(failed(i))await w.fail(i)
   else await w.succeed(i)
  }
  expect(app.see().filter(t=>t==="Try again")).toHaveLength(mask?1:0)
  if(mask){
   await press("Try again")
   const expected=[0,1].filter(failed).map(i=>w.sent[i].input)
   expect(w.sent.slice(2).map(r=>r.input)).toEqual(expect.arrayContaining(expected))
   expect(w.sent.length).toBe(2+expected.length)
   for(let i=w.sent.length-1;i>=2;i--)await w.succeed(i)
   expect(app.see()).not.toContain("Try again")
  }
  await app.close()
 })
}
