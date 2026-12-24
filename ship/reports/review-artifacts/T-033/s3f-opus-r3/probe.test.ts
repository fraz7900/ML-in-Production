// The whole signed-in app with a real renderer, deferred answers, and every announcement recorded.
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
  await act(async () =>
    root.render(React.createElement(SignedInApp, { api: {} as never, session: { ...sessionOf("A"), accountId: ME as never }, wsOrigin: "wss://x.example.test", onSignOut: () => undefined, scope, environment: "test" as never })),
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
  return { sent, scope, see, press, button, ring, fail, succeed, live, reachable, submit, close: async () => act(async () => root.unmount()) };
}
const log = (title: string, seen: unknown) => process.stdout.write(`\n[${process.env.COPY ?? "head"}/${process.env.MUT ?? "-"}] ${title}: ${JSON.stringify(seen)}\n`);

test("A ended call: Block, the same person rings again, the block fails: somebody says it (iOS)", async () => {
  const w = await open();
  await w.ring();
  await w.press("Decline");
  await w.press("Block");
  expect(w.sent.filter((r) => r.kind === "block")).toHaveLength(1);
  await w.ring({ id: CALL_B });
  expect(w.see()).toContain("Sam is calling you");
  await w.fail(0);
  log("A screen", w.see());
  log("A spoken", spoken);
  log("A live regions", w.live());
  expect(w.see()).toContain(DOUBT); // the panel in front of the person writes it ...
  expect(spoken).toEqual([DOUBT]); // ... and says it, once
  await w.close();
});

test("A2 the same without the second ring: said once", async () => {
  const w = await open();
  await w.ring();
  await w.press("Decline");
  await w.press("Block");
  await w.fail(0);
  log("A2 spoken", spoken);
  expect(spoken).toEqual([DOUBT]);
  await w.close();
});

test("A3 Block during a live ring, the same person rings again, the block fails", async () => {
  const w = await open();
  await w.ring();
  await w.press("Block");
  await w.ring({ id: CALL_B });
  await w.fail(0);
  log("A3 screen", w.see());
  log("A3 spoken", spoken);
  log("A3 live regions", w.live());
  await w.close();
});

test("C Sam's block fails after Kim's: Kim's call does not say it for Sam", async () => {
  const w = await open();
  await w.ring();
  await w.press("Block");
  await w.ring({ id: CALL_B, caller: KIM });
  expect(w.see()).toContain("Kim is calling you");
  await w.press("Block");
  await w.fail(1);
  expect(spoken).toEqual([DOUBT]);
  await w.fail(0);
  log("C screen", w.see());
  log("C spoken", spoken);
  expect(w.see()).toContain(BOX_SAM);
  expect(spoken).toEqual([DOUBT]);
  await w.close();
});

test("D under a call only the call is reachable (Android)", async () => {
  const w = await open();
  await w.ring({ id: CALL_C });
  log("D reachable on the tabs", w.reachable());
  const found = w.reachable();
  expect(found).toContain("Sam is calling you");
  expect(found.filter((t) => ["Friends", "Find friends", "Requests", "Settings"].includes(t))).toEqual([]);
  await w.close();
});

test("E the older report fails, the newer one arrives: the person learns that the newer one arrived", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.submit("Someone under 18");
  await w.fail(0);
  await w.succeed(1);
  log("E screen", w.see());
  log("E spoken", spoken);
  log("E form open", w.button("Send report") !== undefined);
  await w.press("Send report"); // the obvious next press: the same report again
  await w.succeed(2);
  log("E sent", w.sent.map((r) => r.input.category));
  await w.press("Back");
  log("E after Back", w.see());
  expect(w.see().some((t) => t.includes("Your report about Sam"))).toBe(true); // harassment never arrived
  await w.close();
});

test("F chat below a call: silent, written, closed again: still silent, then the box after Back", async () => {
  const w = await open();
  await w.press("Sam");
  await w.press("Block");
  await w.ring({ id: CALL_B, caller: KIM });
  await w.fail(0);
  expect(w.see()).toContain(DOUBT);
  expect(w.reachable()).not.toContain(DOUBT);
  expect(spoken).toEqual([]);
  await w.press("Decline");
  await w.press("Close");
  expect(w.reachable()).toContain(DOUBT);
  expect(spoken).toEqual([]);
  await w.press("Back");
  expect(w.see()).toContain(BOX_SAM);
  await w.close();
});

test("G the reverse: the call is closed first, then the chat in front speaks; a success closes it with one Blocked.", async () => {
  const w = await open();
  await w.press("Sam");
  await w.press("Block");
  await w.ring({ id: CALL_B, caller: KIM });
  await w.press("Decline");
  await w.press("Close");
  await w.fail(0);
  expect(spoken).toEqual([DOUBT]);
  await w.press("Block");
  await w.succeed(1);
  expect(spoken).toEqual([DOUBT, "Blocked."]);
  expect(w.see()).not.toContain("Back");
  await w.close();
});

test("H a success under a call closes the chat and nothing says Blocked. in the other person's call", async () => {
  const w = await open();
  await w.press("Sam");
  await w.press("Block");
  await w.ring({ id: CALL_B, caller: KIM });
  await w.succeed(0);
  expect(spoken).toEqual([]);
  expect(w.see()).not.toContain("Blocked.");
  expect(w.see()).not.toContain("Back");
  await w.close();
});

test("I report and block on one call: warning first, thanks waits; the call closed first: the box has it", async () => {
  const w = await open();
  await w.ring();
  await w.press("Decline");
  await w.submit();
  await w.press("Block");
  await w.fail(1);
  await w.succeed(0);
  log("I spoken", [spoken, queued]);
  expect(spoken).toEqual([DOUBT, THANKS]);
  await w.press("Block");
  await w.press("Close");
  await w.fail(2);
  expect(spoken).toEqual([DOUBT, THANKS]);
  expect(w.see()).toContain(BOX_SAM);
  await w.close();
});

test("J Android: the first failure on a call and the retry by hand, once each, no live region with the same words", async () => {
  const os = jest.replaceProperty(Platform, "OS", "android");
  const w = await open();
  await w.ring();
  await w.press("Block");
  await w.fail(0);
  expect(spoken).toEqual([DOUBT]);
  expect(w.live()).toEqual([]);
  await w.press("Block");
  await w.fail(1);
  expect(spoken).toEqual([DOUBT, DOUBT]);
  expect(w.live()).toEqual([]);
  await w.submit();
  await w.fail(2);
  expect(spoken).toEqual([DOUBT, DOUBT]);
  expect(w.live()).toEqual([OFFLINE]);
  await w.close();
  os.restore();
});
