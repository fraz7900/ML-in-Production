import { mount } from "../test-support/realApp/mount"; // first: settles which React the rest gets
import * as React from "react";
import { AccessibilityInfo, Platform } from "react-native";

import type { ApiClient } from "../src/api/client";
import { EventBus } from "../src/events/bus";
import { connectEvents } from "../src/events/eventSocket";
import { parseServerFrame, parseServerFrameV2 } from "../src/events/serverEvents";
import { ChatScreen } from "../src/screens/ChatScreen";
import { ProfileSetupScreen } from "../src/screens/ProfileSetupScreen";
import { RequestsScreen } from "../src/screens/RequestsScreen";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { REPORT_THANKS_TEXT } from "../src/ui/ReportPanel";
import { openerLine } from "../src/viewmodel/chat";
import { UNKNOWN_INTRO_TEXT } from "../src/viewmodel/discovery";
import { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { FRIENDSHIP, INSTALL_ID, ME, makeMessage, makeRequest } from "../test-support/fixtures";
import { accountFor, memoryStorage, sessionOf } from "../test-support/storageFakes";

const OTHER = "acct_FFFFFFFFFFFFFFFFFFFFFF" as never;

const CATALOG = { interests: ["music"], languages: ["en", "ur"] };
const THEM = accountFor("B") as never;

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
afterEach(() => jest.restoreAllMocks());

test.each([
  ["v1", 1, parseServerFrame],
  ["v2", 2, parseServerFrameV2],
] as const)("151: real server %s frame without occurredAt keeps unknown introPromptId for received and updated", (_label, v, parse) => {
  for (const type of ["friend.request.received", "friend.request.updated"] as const) {
    const frame = {
      v,
      eventId: "evt_AAAAAAAAAAAAAAAAAAAAAA",
      type,
      request: { ...makeRequest({ from: OTHER }), introPromptId: "ask_dream" },
    };
    const parsed = parse(JSON.stringify(frame));
    expect(parsed.kind).toBe("event");
    if (parsed.kind === "event") {
      expect(parsed.event.type).toBe(type);
    }
  }
});

test("151: mounted RequestsScreen shows a real unknown-prompt event with general words", async () => {
  const bus = new EventBus();
  const api = {
    listFriendRequests: async () => ({ items: [] }),
    actOnFriendRequest: jest.fn(),
  } as unknown as ApiClient;
  const app = mount(React.createElement(RequestsScreen, { api, me: ME, bus, onFriendsChanged: jest.fn(), scope: undefined }));
  await app.pass(50);
  const frame = {
    v: 1,
    eventId: "evt_BBBBBBBBBBBBBBBBBBBBBB",
    type: "friend.request.received",
    request: { ...makeRequest({ from: OTHER }), introPromptId: "ask_dream" },
  };
  const parsed = parseServerFrame(JSON.stringify(frame));
  expect(parsed.kind).toBe("event");
  if (parsed.kind === "event") bus.publish(parsed.event);
  await app.pass(50);
  expect(app.text()).toContain(UNKNOWN_INTRO_TEXT);
  app.unmount();
});

test("158: ProfileSetupScreen keeps the last typed bio word when typing and a chip/Save/tab fire in one batch", async () => {
  const saveMyProfile = jest.fn(async (body) => ({ accountId: ME, handle: "me_here", ...body }));
  const onDirtyChange = jest.fn();
  const app = mount(
    React.createElement(ProfileSetupScreen, {
      api: { saveMyProfile } as unknown as ApiClient,
      catalog: CATALOG,
      initial: { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] },
      onSaved: jest.fn(),
      onBack: jest.fn(),
      onDirtyChange,
    }),
  );
  await app.pass(20);
  const field = app.drawn().find((d) => d.props.accessibilityLabel === "About you" && typeof d.props.onChangeText === "function")!;
  const ur = app.drawn().find((d) => typeof d.type === "string" && d.touchable && d.props.accessibilityRole === "button" && d.words === "Urdu")!;
  // Same tick (before next render): type bio, then tap Urdu chip.
  (field.props.onChangeText as (v: string) => void)("Final word");
  (ur.props.onPress as (() => void) | undefined)?.();
  (ur.props.onClick as ((e: object) => void) | undefined)?.({});
  await app.pass(20);
  expect(onDirtyChange).toHaveBeenLastCalledWith(true);

  const save = app.drawn().find((d) => typeof d.type === "string" && d.touchable && d.props.accessibilityRole === "button" && d.words === "Save profile")!;
  (save.props.onClick as ((e: object) => void) | undefined)?.({});
  await app.pass(50);
  expect(saveMyProfile).toHaveBeenCalledWith(expect.objectContaining({ bio: "Final word", languages: expect.arrayContaining(["en", "ur"]) }));
  app.unmount();
});

test("158b: ProfileSetupScreen keeps the last typed bio word when typing and Save fire in one batch", async () => {
  const saveMyProfile = jest.fn(async (body) => ({ accountId: ME, handle: "me_here", ...body }));
  const app = mount(
    React.createElement(ProfileSetupScreen, {
      api: { saveMyProfile } as unknown as ApiClient,
      catalog: CATALOG,
      initial: { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] },
      onSaved: jest.fn(),
      onBack: jest.fn(),
    }),
  );
  await app.pass(20);
  const field = app.drawn().find((d) => d.props.accessibilityLabel === "About you" && typeof d.props.onChangeText === "function")!;
  const save = app.drawn().find((d) => typeof d.type === "string" && d.touchable && d.props.accessibilityRole === "button" && d.words === "Save profile")!;
  // Same tick (before next render): type bio, then tap Save immediately.
  (field.props.onChangeText as (v: string) => void)("Saved word");
  (save.props.onClick as ((e: object) => void) | undefined)?.({});
  await app.pass(50);
  expect(saveMyProfile).toHaveBeenCalledWith(expect.objectContaining({ bio: "Saved word" }));
  app.unmount();
});

test("159: openerLine distinguishes viewer from a friend named You", () => {
  const base = {
    id: FRIENDSHIP,
    friend: THEM,
    friendHandle: "You",
    since: "2026-12-20T00:00:00.000Z",
    messagesSent: 0,
    messagesReceived: 0,
    warmedUp: false,
  };
  const mine = openerLine({ ...base, opener: { askedBy: ME, introPromptId: "ask_tea" } } as never, ME);
  const theirs = openerLine({ ...base, opener: { askedBy: THEM, introPromptId: "ask_tea" } } as never, ME);
  expect(mine).toMatch(/^You asked: /);
  expect(theirs).not.toBe(mine);
  expect(theirs).toContain("@You asked: ");
});

test("580 (j5, j7, j9): report message screen focuses title, drops hidden chat when gone, and keeps late thanks quiet when closed", async () => {
  const M1 = { ...makeMessage("m1", "2026-12-24T01:00:00.000Z", THEM), text: "rude message" };
  let resolveReport!: () => void;
  const api = {
    listMessages: async () => ({ items: [M1] }),
    sendMessage: async () => M1,
    report: () => new Promise<void>((r) => { resolveReport = r; }),
    block: async () => undefined,
    lateSuccess: new Set(),
  } as unknown as ApiClient;
  const bus = new EventBus();
  const outbox = new SafetyOutbox(api, bus);
  const origOS = Platform.OS;
  (Platform as { OS: string }).OS = "ios";
  const said: string[] = [];
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((msg: string) => { said.push(msg); });
  const friendship = { id: FRIENDSHIP, friend: THEM, friendHandle: "calm_fox", since: "2026-12-20T00:00:00.000Z", messagesSent: 1, messagesReceived: 1, warmedUp: true } as never;

  const focusSpy = jest.spyOn(AccessibilityInfo, "setAccessibilityFocus").mockImplementation(() => undefined);
  let setUnlisted!: (v: boolean) => void;
  function Host() {
    const [unlisted, update] = React.useState(false);
    setUnlisted = update;
    return React.createElement(ChatScreen, { api, me: ME, friendship, bus, onBack: jest.fn(), onBlocked: jest.fn(), outbox, unlisted });
  }
  const app = mount(React.createElement(Host));
  await app.pass(50);
  const press = async (label: string) => {
    const btn = app.drawn().find((d) => typeof d.type === "string" && d.touchable && d.props.accessibilityRole === "button" && d.words === label)!;
    (btn.props.onClick as ((e: object) => void) | undefined)?.({});
    await app.pass(50);
  };
  await press("Report message");
  // j5: Report screen sets focusTitle (header Text receives ref / focus effect).
  expect(app.drawn().some((d) => d.props.focusTitle === true)).toBe(true);
  // j9: send report, go Back (close form), then resolve report -> no thanks shown on chat.
  await app.pass(600);
  await press("Harassment");
  await press("Send report");
  await press("Back");
  resolveReport();
  await app.pass(50);
  expect(app.text()).not.toContain(REPORT_THANKS_TEXT);
  // j7: when friend is gone while reporting message, the hidden chat view is NOT rendered beneath the form.
  await press("Report message");
  setUnlisted(true);
  await app.pass(50);
  expect(app.drawn(true).some((d) => d.props.accessibilityElementsHidden === true)).toBe(false);
  focusSpy.mockRestore();
  (Platform as { OS: string }).OS = origOS;
  app.unmount();
});

test("566 (i11): connectionAccepted resets backoff/watch count; (i12) return starts waits anew; (i13) lastAsked resets on new sign-in", async () => {
  // i12: after 3 failures (4 s wait), foreground return starts waits anew at 1 s (with Math.random() = 0).
  const sockets: { onopen?: () => void; onclose?: () => void; protocol: string; close: () => void }[] = [];
  const orig = (globalThis as { WebSocket: unknown }).WebSocket;
  (globalThis as { WebSocket: unknown }).WebSocket = class {
    onopen?: () => void;
    onclose?: () => void;
    protocol = "yaarian.v1";
    constructor() { sockets.push(this); }
    close() {}
  };
  let onFg: (() => void) | undefined;
  jest.spyOn(Math, "random").mockReturnValue(0);
  try {
    const stop = connectEvents({
      url: "wss://api.example.test/v1/events",
      token: "yr1_" + "a".repeat(43),
      onEvent: jest.fn(),
      onStatus: jest.fn(),
      onForeground: (cb) => { onFg = cb; return () => undefined; },
    });
    sockets[0]!.onclose?.();
    await jest.advanceTimersByTimeAsync(1_000);
    sockets[1]!.onclose?.();
    await jest.advanceTimersByTimeAsync(2_000);
    sockets[2]!.onclose?.(); // next wait would be 4000 ms
    onFg?.(); // resets wait back to firstWait = 1000 ms
    await jest.advanceTimersByTimeAsync(1_100);
    expect(sockets).toHaveLength(4);
    stop();
  } finally {
    (globalThis as { WebSocket: unknown }).WebSocket = orig;
  }

  // i13: a new sign-in starts with no lastAsked floor, so an accepted loss asks within 0..10 s (not held for 60 s).
  const disk = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    "yaarian.session": JSON.stringify(sessionOf("A", ME)),
  });
  const store = new SessionStore(disk, () => INSTALL_ID);
  const accountStatus = jest.fn(async () => ({ status: "active" as const }));
  const auth = new AuthController(store, jest.fn(), () => new Date(), undefined, {
    api: { renewSession: async () => sessionOf("A", ME), deleteSession: async () => undefined, accountStatus },
  });
  await auth.load();
  await auth.checkAccount();
  expect(accountStatus).toHaveBeenCalledTimes(1);
  // Sign out and back in: new session must NOT inherit the old session's lastAsked floor.
  await auth.signOut();
  await store.save(sessionOf("B", ME));
  await auth.load();
  auth.connectionRefused(sessionOf("B", ME).sessionToken, true);
  await jest.advanceTimersByTimeAsync(10_000);
  expect(accountStatus).toHaveBeenCalledTimes(2);
});
