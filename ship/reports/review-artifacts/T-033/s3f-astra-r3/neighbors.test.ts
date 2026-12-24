import * as React from "react";
import { act } from "react";
import { AccessibilityInfo, Platform } from "react-native";

import { ApiError } from "@app/src/api/errors";
import { EventBus } from "@app/src/events/bus";
import { SignedInApp } from "@app/src/SignedInApp";
import { SessionScope } from "@app/src/sync/sessionScope";
import { CALL_B, CALL_C, FakeClock, incoming, ringing } from "@app/test-support/callFakes";
import { FRIEND, FRIENDSHIP, ME } from "@app/test-support/fixtures";
import { deferred, sessionOf } from "@app/test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
jest.mock("@app/src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { createRoot } = require("test-renderer");
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const KIM = "acct_KKKKKKKKKKKKKKKKKKKKKK";
const DOUBT = "We don't know if this person is blocked. Please try again.";
const BOX_SAM = "We don't know if Sam is blocked. Try again.";
const OFFLINE = "Can't reach Yaarian. Check your connection.";
const THANKS = "Thanks, we received your report.";

const spoken: string[] = [];
const queued: (boolean | null)[] = [];
jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((t: string) => void (spoken.push(t), queued.push(null)));
jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((t: string, o: any) => void (spoken.push(t), queued.push(o.queue === true)));
beforeEach(() => {
  spoken.length = 0;
  queued.length = 0;
});

const all = (n: any): any[] => (typeof n === "string" ? [] : [n, ...n.children.flatMap(all)]);
const text = (n: any): string => (typeof n === "string" ? n : n.children.map(text).join(""));

async function open() {
  const sent: any[] = [];
  const request = (kind: string) => (input: any) => {
    const reply = deferred<void>();
    sent.push({ kind, input, reply });
    return reply.promise;
  };
  const api = {
    block: request("block"),
    report: request("report"),
    listFriends: async () => ({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "Sam" }, { id: "frnd_K", friend: KIM, friendHandle: "Kim" }] }),
    listFriendRequests: async () => ({ items: [] }),
    getCatalog: async () => ({ interests: ["chess"], languages: ["en"] }),
    getMyProfile: async () => ({ accountId: ME, handle: "me", languages: ["en"], interests: ["chess"] }),
    listMessages: async () => ({ items: [] }),
    actOnCall: async () => new Promise(() => undefined),
    callAction: async () => new Promise(() => undefined),
  };
  const scope = new SessionScope({ api: api as never, bus: new EventBus() });
  const root = createRoot();
  const frames:string[][]=[]
  await act(async () =>
    root.render(React.createElement(React.Profiler,{id:"app",onRender:()=>{frames.push(all(root.container).filter(n=>n.type==="Text").map(text))}},React.createElement(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as never }, wsOrigin: "wss://x.example.test", onSignOut: () => undefined, scope, environment: "test" as never }))),
  );
  const nodes = () => all(root.container);
  const see = () => nodes().filter((n) => n.type === "Text").map(text).filter((t) => t !== "");
  const button = (label: string) => nodes().filter((n) => n.props.accessibilityRole === "button" && text(n) === label).at(-1);
  const press = async (label: string) => {
    const target = button(label);
    if (target === undefined) throw new Error(`no button ${label} in ${see().join(" | ")}`);
    await act(async () => (target.props.onPress ? target.props.onPress() : target.props.onClick({ stopPropagation: () => undefined })));
  };
  const at = (ms: number) => new Date(Date.now() + ms).toISOString();
  const ring = async (over: object = {}) =>
    act(async () => scope.bus.publish(ringing({ ...incoming(new FakeClock()), createdAt: at(0), ringExpiresAt: at(60_000), ...over } as never) as never));
  const fail = async (i: number) => act(async () => sent[i].reply.reject(new ApiError("network", 0)));
  const succeed = async (i: number) => act(async () => sent[i].reply.resolve());
  const live = () => nodes().filter((n) => n.props.accessibilityLiveRegion === "polite").map(text).filter((t) => t !== "");
  /** Texts and buttons a screen reader finds on Android: nothing below a view that hides its descendants. */
  const reachable = (n: any = root.container): string[] =>
    typeof n === "string" ? [] : n.props.importantForAccessibility === "no-hide-descendants" ? [] : [...(n.type === "Text" ? [text(n)] : []), ...n.children.flatMap(reachable)];
  const submit = async (category = "Harassment") => {
    if (button("Send report") === undefined) await press("Report");
    await press(category);
    await press("Send report");
  };
  return { frames, sent, scope, see, press, button, ring, fail, succeed, live, reachable, submit, close: async () => act(async () => root.unmount()) };
}

const box = "Your report about Sam may not have been sent. Try again.";

for (const os of ["android","ios"]) test(os+" ringing, retry, same peer rings, different peer",async()=>{
 const system = jest.replaceProperty(Platform,"OS",os)
 try {
 const w=await open()
 await w.ring()
 await w.press("Block")
 await w.fail(0)
 expect(w.see()).toContain(DOUBT)
 expect(w.live()).not.toContain(DOUBT)
 expect(spoken).toEqual([])
 await w.press("Block")
 await w.fail(1)
 expect(w.live()).toEqual([DOUBT])
 expect(spoken).toEqual(os==="ios"?[DOUBT]:[])
 await w.press("Block")
 await w.ring({id:CALL_B})
 await w.fail(2)
 expect(w.live()).toContain(DOUBT)
 expect(spoken).toEqual(os==="ios"?[DOUBT,DOUBT]:[])
 await w.press("Block")
 await w.ring({id:CALL_C,caller:KIM})
 await w.press("Block")
 await w.fail(4)
 const before = [...spoken]
 await w.fail(3)
 expect(spoken).toEqual(before)
 expect(w.see()).toContain(BOX_SAM)
 expect(w.see()).not.toContain("Blocked.")
 await w.close()
 } finally { system.restore() }
})
test("783 after Back the failed category can be retried",async()=>{
 const w=await open()
 await w.press("Sam")
 await w.submit()
 await w.submit("Someone under 18")
 await w.fail(0)
 await w.succeed(1)
 expect(w.button("Send report")).toBeUndefined()
 expect(spoken).toEqual([OFFLINE,THANKS])
 await w.press("Back")
 expect(w.see()).toContain(box)
 await w.press("Try again")
 expect(w.sent[2].input).toEqual(w.sent[0].input)
 await w.close()
})
test("783 both answers under a call, then another category on the same chat",async()=>{
 const w=await open()
 await w.press("Sam")
 await w.submit()
 await w.submit("Someone under 18")
 await w.ring({caller:KIM})
 await w.fail(0)
 expect(w.reachable()).not.toContain(OFFLINE)
 await w.succeed(1)
 await w.press("Decline")
 await w.press("Close")
 expect(spoken).toEqual([])
 const before=w.see()
 await w.submit("Spam or scam")
 await w.succeed(2)
 await w.press("Back")
 console.log({before,after:w.see(),spoken})
 expect([...before,...w.see()]).toEqual(expect.arrayContaining([expect.stringMatching(/Can't reach|may not have been sent/)]))
 await w.close()
})
test.each(["ended call","chat"])("783 Android on %s, replies together then leave",async(surface)=>{
 const system=jest.replaceProperty(Platform,"OS","android")
 try{
 const w=await open()
 if(surface==="ended call"){
   await w.ring()
   await w.press("Decline")
 } else await w.press("Sam")
 await w.submit()
 await w.submit("Someone under 18")
 w.frames.length=0
 await act(async()=>{
 w.sent[0].reply.reject(new ApiError("network",0))
 w.sent[1].reply.resolve()
 })
 const before=w.see()
 if(surface==="ended call")await w.press("Close")
 else {
   await w.submit("Spam or scam")
   await w.succeed(2)
   await w.press("Back")
 }
 const notices=w.frames.map(f=>f.filter(t=>[THANKS,OFFLINE,box].includes(t)))
 console.log({notices,spoken})
 expect(w.frames.length).toBeGreaterThan(0)
 expect(notices.flat()).toEqual(expect.arrayContaining([expect.stringMatching(/Can't reach|may not have been sent/)]))
 await w.close()
 }finally{system.restore()}
})
test("723 latest failure has its own error when an older request fails last",async()=>{
 const w=await open()
 await w.press("Sam")
 await w.submit()
 await w.submit("Spam or scam")
 await w.submit("Someone under 18")
 await act(async()=>w.sent[2].reply.reject(new ApiError("rate_limited",429)))
 const limit="Too many tries. Please wait a moment."
 expect(w.see()).toContain(limit)
 await w.fail(0)
 await w.succeed(1)
 expect(w.button("Send report")).toBeDefined()
 expect(w.see()).toContain(limit)
 await w.close()
})

