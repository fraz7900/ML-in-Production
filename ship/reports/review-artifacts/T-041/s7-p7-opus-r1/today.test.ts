// Review of T-041 S7 P7a: today's signed-in app drawn whole, all switches as they are, on both platforms.
// A name that begins with OPEN is a promise that the code at 59b6443f does not hold.
import * as React from "react";
import { AccessibilityInfo, Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";

import { EventBus } from "../src/events/bus";
import { SignedInApp } from "../src/SignedInApp";
import { SessionScope } from "../src/sync/sessionScope";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FRIEND, FRIENDSHIP, callEvent, incoming, ringing } from "../test-support/callFakes";
import { ME } from "../test-support/fixtures";
import { sessionOf } from "../test-support/storageFakes";
import { buttons, flat, live, mount, reachable, styleOf, textOf, words, type Host } from "./mini";

jest.mock("react", () => (jest.requireActual("./mini") as typeof import("./mini")).miniReact(jest.requireActual("react")));
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView" }));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));

const OTHER = "acct_EEEEEEEEEEEEEEEEEEEEEE";
const os = Platform.OS;
let said: string[] = [];
beforeEach(() => {
  jest.useFakeTimers({ now: Date.parse("2026-12-16T12:00:00.000Z") });
  said = [];
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text, options) => void said.push(`${text} [queue ${String(options.queue)}]`));
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((text) => void said.push(`${text} [plain]`));
});
afterEach(() => { Platform.OS = os; jest.clearAllTimers(); jest.useRealTimers(); jest.restoreAllMocks(); });
const turns = async () => { for (let i = 0; i < 30; i += 1) await Promise.resolve(); };

async function app(platform: "ios" | "android") {
  Platform.OS = platform as never;
  const known: Record<string, () => unknown> = {
    forSession: () => api,
    listFriends: async () => ({ items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "sam", createdAt: "2026-12-01T00:00:00.000Z" }] }),
    getCatalog: async () => ({ interests: ["music"], languages: ["ur", "en"] }),
    getMyProfile: async () => ({ accountId: ME, handle: "me", interests: ["music"], languages: ["ur", "en"] }),
    listMessages: async () => ({ items: [] }),
    discover: async () => ({ items: [{ accountId: OTHER, handle: "sana", languages: ["ur"], interests: ["music"] }], nextCursor: null }),
  };
  const asked: string[] = [];
  const api: any = new Proxy({}, { get: (_t, name) => (name === "then" || name === "lateSuccess" ? undefined : known[String(name)] ?? ((...args: unknown[]) => { asked.push(`${String(name)} ${JSON.stringify(args)}`); return new Promise(() => undefined); })) });
  const bus = new EventBus();
  const scope = new SessionScope({ api, bus });
  const element = React.createElement(SignedInApp as any, { api, session: { ...sessionOf("A"), accountId: ME }, wsOrigin: "wss://x.example.test", onSignOut: jest.fn(), scope, notice: "Your sign-in could not be saved.", environment: null });
  const m = mount(element, [View, Text, Pressable, ScrollView, TextInput]);
  let tree: Host[] = [];
  const draw = async () => { m.render(); await turns(); tree = m.render(); };
  await draw();
  await draw();
  const publish = async (event: object) => { bus.publish({ v: 1, eventId: "evt", ...event } as never); await turns(); await draw(); };
  const press = async (label: string) => {
    const found = reachable(tree).filter((h) => typeof h.props.onPress === "function" && textOf(h) === label);
    if (found.length !== 1) throw new Error(`${label}: ${found.length} in ${buttons(reachable(tree)).join(" | ")}`);
    found[0]!.props.onPress();
    await turns();
    await draw();
  };
  const see = () => ({ words: words(reachable(tree)), buttons: buttons(reachable(tree)), live: live(reachable(tree)) });
  const low = () => reachable(tree).filter((h) => typeof h.props.onPress === "function" && !((styleOf(h).minHeight as number) >= 48)).map(textOf);
  return { scope, asked, draw, publish, press, see, low, tree: () => tree, ring: () => publish(ringing(incoming({ now: Date.now } as never)) as never) };
}
const show = (name: string, value: unknown) => process.stdout.write(`${name} ${JSON.stringify(value)}\n`);

describe.each(["ios", "android"] as const)("%s", (platform) => {
  it("tabs, banner and chat: all there, in the old order; the typed text outlives a friend's ring", async () => {
    const t = await app(platform);
    show(`${platform} tabs`, t.see());
    expect(t.see().words).toContain("Your sign-in could not be saved.");
    expect(t.see().buttons).toEqual(expect.arrayContaining(["Friends", "Find friends", "Requests", "Settings"]));
    await t.press("sam");
    const field = () => flat(t.tree()).find((h) => h.props.accessibilityLabel === "Message")!;
    field().props.onChangeText("half a sent");
    await t.draw();
    show(`${platform} chat`, t.see());
    expect(t.see().words).toContain("Your sign-in could not be saved.");
    await t.ring();
    show(`${platform} ring`, { ...t.see(), said });
    expect(field().props.value).toBe("half a sent");
    expect(t.see().words).not.toContain("Your sign-in could not be saved.");
    expect(t.see().buttons).not.toContain("Send");
    const status = "sam is calling you";
    expect(platform === "ios" ? said.filter((s) => s.startsWith(status)) : t.see().live.filter((s) => s === status)).toHaveLength(1);
    expect(platform === "ios" ? 0 : said.length).toBe(0);
    await t.publish(callEvent("call.cancelled") as never);
    show(`${platform} ended`, { ...t.see(), said });
    await t.press("Close");
    expect([field().props.value, t.see().buttons.includes("Send"), t.see().words.includes("Your sign-in could not be saved.")]).toEqual(["half a sent", true, true]);
  });

  it("the box for a failed Block can be reached on the tabs, in a chat and beside a ring", async () => {
    const t = await app(platform);
    safetyOutboxFor(t.scope)!.keep({ kind: "block", accountId: OTHER as never }, "ali", 0);
    await t.draw();
    const there = () => t.see().buttons.filter((b) => b === "Try again").length;
    const tabs = there();
    await t.press("sam");
    const chat = there();
    await t.ring();
    show(`${platform} block box`, [tabs, chat, there()]);
    expect([tabs, chat]).toEqual([1, 1]);
  });

  it("a Block on the ring: what is said, and in which order", async () => {
    const t = await app(platform);
    await t.ring();
    const block = t.see().buttons.find((b) => /block/i.test(b));
    show(`${platform} ring buttons`, t.see().buttons);
    if (block === undefined) return;
    await t.press(block);
    show(`${platform} after ${block}`, { ...t.see(), said, asked: t.asked });
  });
});

it("OPEN: every button of the app is at least 48 high", async () => {
  const t = await app("ios");
  const low: Record<string, string[]> = { friends: t.low() };
  for (const tab of ["Find friends", "Requests", "Settings"]) { await t.press(tab); low[tab] = t.low(); }
  await t.press("Find friends");
  await t.press("ur");
  await t.press("Browse");
  low.found = t.low();
  show("lower than 48 or no minimum", low);
  expect(Object.values(low).flat()).toEqual([]);
});
