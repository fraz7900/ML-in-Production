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

/** F-T-033-781. Green at 988083c7 (COPY=old), red at 33d37c8c: the panel in front writes the failure, nobody says it. */
test("781 Block on an ended call, the same person rings again, the block fails: it is said once (iOS)", async () => {
  const w = await open();
  await w.ring();
  await w.press("Decline");
  await w.press("Block");
  await w.ring({ id: CALL_B });
  expect(w.see()).toContain("Sam is calling you");
  await w.fail(0);
  log("781 screen", w.see());
  log("781 spoken", spoken);
  expect(w.see()).toContain(DOUBT);
  expect(spoken).toEqual([DOUBT]);
  await w.close();
});

test("781b the retry after a first failure, the same person rings again, the retry fails: said again (iOS)", async () => {
  const w = await open();
  await w.ring();
  await w.press("Block");
  await w.fail(0);
  const before = spoken.length;
  await w.press("Block");
  await w.ring({ id: CALL_B });
  await w.fail(1);
  log("781b screen", w.see());
  log("781b spoken", spoken);
  expect(w.see()).toContain(DOUBT);
  expect(spoken.slice(before)).toEqual([DOUBT]);
  await w.close();
});

/** 782: Kim's call says the failure a second time, for Sam. */
test("782 Sam's block fails after Kim's: Kim's call does not say it again", async () => {
  const w = await open();
  await w.ring();
  await w.press("Block");
  await w.ring({ id: CALL_B, caller: KIM });
  await w.press("Block");
  await w.fail(1);
  const before = spoken.length;
  await w.fail(0);
  log("782 spoken after Kim's failure", spoken.slice(before));
  expect(spoken.slice(before)).toEqual([]);
  await w.close();
});

/** 783: the newer report arrived, the older one did not. Without and with the obvious next press. */
test("783 a newer report's success is told although an older one failed", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.submit("Someone under 18");
  await w.fail(0);
  await w.succeed(1);
  log("783 told", [w.see().filter((t) => t === OFFLINE || t === THANKS), spoken]);
  expect(spoken).toContain(THANKS);
  await w.close();
});
test("783b Back straight away: the box still has the older report", async () => {
  const w = await open();
  await w.press("Sam");
  await w.submit("Harassment");
  await w.submit("Someone under 18");
  await w.fail(0);
  await w.succeed(1);
  await w.press("Back");
  expect(w.see()).toContain("Your report about Sam may not have been sent. Try again.");
  await w.close();
});
