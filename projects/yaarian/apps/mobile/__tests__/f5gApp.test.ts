import { mount, type Mounted } from "../test-support/realApp/mount";
import React from "react";
import { AccessibilityInfo, Platform, Text } from "react-native";

import { AppRoot } from "../App";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { REPORT_THANKS_TEXT } from "../src/ui/ReportPanel";
import * as kit from "../src/ui/kit";
import { CoveredContext } from "../src/ui/Underneath";
import { errorText } from "../src/viewmodel/errorText";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const CATALOG = { interests: ["music"], languages: ["en"] };
const CARD = { accountId: FRIEND, handle: "quiet_owl", ...CATALOG };
const FRIENDS = "GET /v1/friendships";
const TIMEOUT = 31_000;
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };
const ok = () => new Response(null, { status: 204 });
const broken = () => jsonResponse({ error: "internal" }, 500);

type PhoneOS = "ios" | "android";
type Form = "message" | "profile";
type Failure = "500" | "timeout";
const phones = ["ios", "android"] as const;
const forms = ["message", "profile"] as const;
const words = ["", "He wrote this"] as const;
const failures = ["500", "timeout"] as const;

function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => { resolve = done; });
  return { promise, resolve };
}

class Socket {
  onopen: (() => void) | null = null;
  protocol = "yaarian.v1";
  close() {}
}

const phone = globalThis as { WebSocket: unknown };
const originalSocket = phone.WebSocket;
let mounted: Mounted | undefined;
beforeEach(() => {
  jest.useFakeTimers();
  phone.WebSocket = Socket;
});
afterEach(() => {
  mounted?.unmount();
  mounted = undefined;
  phone.WebSocket = originalSocket;
  jest.restoreAllMocks();
  jest.useRealTimers();
});

function action(app: Mounted, label: string) {
  return app.drawn().find(({ type, props, words, touchable }) =>
    touchable && typeof type === "string" && typeof props.onClick === "function" &&
    (props.accessibilityLabel === label || words === label),
  );
}

async function press(app: Mounted, label: string) {
  await app.pass(650);
  const button = action(app, label);
  if (button === undefined) throw new Error(`No ${label} in ${app.text()}`);
  button.props.onClick!(event);
  await app.pass(650);
}

function watchThanks(os: PhoneOS) {
  jest.replaceProperty(Platform, "OS", os);
  const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  announce.mockClear();
  const realNotice = kit.Notice;
  let liveUpdates = 0;
  jest.spyOn(kit, "Notice").mockImplementation(function Observe(props) {
    const covered = React.useContext(CoveredContext);
    const previous = React.useRef<string | null | undefined>(undefined);
    React.useLayoutEffect(() => {
      if (props.live && props.text === REPORT_THANKS_TEXT && previous.current === null && !covered()) liveUpdates += 1;
      previous.current = props.text;
    });
    return React.createElement(realNotice, props);
  });
  return () => os === "ios" ? announce.mock.calls.filter(([line]) => line === REPORT_THANKS_TEXT).length : liveUpdates;
}

function visibleThanks(app: Mounted) {
  return app.drawn().some(({ type, props, words }) =>
    type === Text && props.accessibilityLiveRegion === "polite" && words === REPORT_THANKS_TEXT,
  );
}

async function openForm(os: PhoneOS, form: Form, text = "") {
  const said = watchThanks(os);
  const posts: ReturnType<typeof deferredResponse>[] = [];
  const friendships = { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: CARD.handle, since: "2026-12-01T00:00:00.000Z" }] };
  let updateRequired = false;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    switch (`${init.method} ${new URL(url).pathname}`) {
      case "GET /v1/catalog": return jsonResponse(CATALOG);
      case "GET /v1/me/profile": return jsonResponse({ ...CARD, accountId: ME, handle: "me_here" });
      case "GET /v1/discovery": return jsonResponse({ items: [CARD], nextCursor: null });
      case `GET /v1/profiles/${FRIEND}`: return jsonResponse(CARD);
      case FRIENDS: return updateRequired ? jsonResponse({ error: "client_too_old" }, 403) : jsonResponse(friendships);
      case `GET /v1/friendships/${FRIENDSHIP}/messages`:
        return jsonResponse({ items: [makeMessage("m1", "2026-12-24T00:00:00.000Z", FRIEND)] });
      case "GET /v1/account/status": return jsonResponse({ status: "active" });
      case "POST /v1/blocks": return ok();
      case "POST /v1/reports": {
        const post = deferredResponse();
        posts.push(post);
        return post.promise;
      }
      default: return jsonResponse({ items: [] });
    }
  }) as typeof fetch;
  const store = new SessionStore(memoryStorage({
    "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sessionOf("A", ME)),
  }), () => INSTALL_ID);
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const app = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" }));
  mounted = app;
  await app.pass();
  if (form === "profile") {
    await press(app, "Find friends");
    await press(app, "Music");
    await press(app, "Browse");
  }
  const tile = app.find("friend tile", ({ type, props, words }) =>
    typeof type === "string" && typeof props.onClick === "function" && words.includes(CARD.handle),
  );
  tile.props.onClick!(event);
  await app.pass(650);
  await press(app, form === "message" ? "Report message" : "Report");
  await press(app, "Harassment");
  if (text !== "") {
    const field = app.find("report words", ({ type, props }) =>
      typeof type === "string" && typeof props.onChangeText === "function",
    );
    field.props.onChangeText!(text);
    await app.pass();
  }

  const cover = async () => {
    updateRequired = true;
    await owner.scopes.current()!.api.listFriends().catch(() => undefined);
    updateRequired = false;
    await app.pass();
    expect(action(app, "Not now")).toBeDefined();
  };
  return { app, said, posts, cover };
}

async function timeOutFirst({ app, posts, said }: Awaited<ReturnType<typeof openForm>>) {
  await press(app, "Send report");
  await app.pass(TIMEOUT);
  expect(app.text()).toContain("Can't reach Yaarian");
  expect(posts).toHaveLength(1);
  expect(said()).toBe(0);
}

async function finishRetry(app: Mounted, retry: ReturnType<typeof deferredResponse>, failure: Failure) {
  if (failure === "500") retry.resolve(broken());
  await app.pass(failure === "timeout" ? TIMEOUT : 0);
}

const retries = phones.flatMap((os) => forms.flatMap((form) => words.flatMap((text) => failures.map((failure) => ({ os, form, text, failure })))));

test.each(retries)("one uncovered receipt is thanked on the $form form ($os, words '$text', retry $failure)", async ({ os, form, text, failure }) => {
  const q = await openForm(os, form, text);
  const { app, posts, said } = q;
  await timeOutFirst(q);
  await press(app, "Send report");
  expect(posts).toHaveLength(2);
  posts[0]!.resolve(ok());
  await app.pass();
  const firstThanks = said();
  const firstVisible = visibleThanks(app);
  await finishRetry(app, posts[1]!, failure);
  if (form === "message") await press(app, "Back");
  expect({ firstThanks, firstVisible, total: said() }).toEqual({ firstThanks: 1, firstVisible: true, total: 1 });
  expect(action(app, form === "message" ? "Report message" : "Report")).toBeDefined();
  expect(action(app, "Send report")).toBeUndefined();
});

test.each(retries)("one covered receipt waits until it can be said ($os, $form, words '$text', retry $failure)", async ({ os, form, text, failure }) => {
  const q = await openForm(os, form, text);
  const { app, cover, posts, said } = q;
  await timeOutFirst(q);
  await press(app, "Send report");
  expect(posts).toHaveLength(2);
  await cover();
  posts[0]!.resolve(ok());
  await app.pass();
  expect(said()).toBe(0);
  expect(visibleThanks(app)).toBe(false);
  await press(app, "Not now");
  await finishRetry(app, posts[1]!, failure);
  if (form === "message") await press(app, "Back");
  expect(said()).toBe(1);
  expect(visibleThanks(app)).toBe(true);
});

const twoReceipts = phones.flatMap((os) => forms.flatMap((form) => words.map((text) => ({ os, form, text }))));
test.each(twoReceipts)("two 204s with the first uncovered are thanked once ($os, $form, words '$text')", async ({ os, form, text }) => {
  const q = await openForm(os, form, text);
  const { app, posts, said } = q;
  await timeOutFirst(q);
  await press(app, "Send report");
  expect(posts).toHaveLength(2);
  posts[0]!.resolve(ok());
  await app.pass();
  posts[1]!.resolve(ok());
  await app.pass();
  if (form === "message") await press(app, "Back");
  expect(said()).toBe(1);
});

test("two 204s can each be thanked when the first arrives under a cover", async () => {
  const q = await openForm("ios", "message");
  const { app, cover, posts, said } = q;
  await timeOutFirst(q);
  await press(app, "Send report");
  expect(posts).toHaveLength(2);
  await cover();
  posts[0]!.resolve(ok());
  await app.pass();
  expect(said()).toBe(0);
  await press(app, "Not now");
  posts[1]!.resolve(ok());
  await app.pass();
  expect(said()).toBe(1);
  await press(app, "Back");
  // F-T-048-760 permits a thanks for each acceptance. The first receipt waited behind the form.
  expect(said()).toBe(2);
});

test.each(phones)("a wordless receipt waits behind Block confirmation (%s)", async (os) => {
  const q = await openForm(os, "message");
  const { app, posts, said } = q;
  await timeOutFirst(q);
  await press(app, "Send report");
  expect(posts).toHaveLength(2);
  await press(app, "Block");
  expect(action(app, "Go back")).toBeDefined();
  expect(action(app, "Sending…")).toBeUndefined();
  posts[0]!.resolve(ok());
  await app.pass();
  expect(said()).toBe(0);
  await finishRetry(app, posts[1]!, "500");
  const duringConfirmation = said();
  await press(app, "Block");
  expect(action(app, "Find friends")).toBeDefined();
  expect({ duringConfirmation, total: said() }).toEqual({ duringConfirmation: 0, total: 1 });
});

test.each(phones)("a late wordless receipt for another reason waits for the message form to be left (%s)", async (os) => {
  const q = await openForm(os, "message");
  const { app, posts, said } = q;
  await timeOutFirst(q);
  await press(app, "Spam or scam");
  await press(app, "Send report");
  expect(posts).toHaveLength(2);
  posts[0]!.resolve(ok());
  await app.pass();
  expect(said()).toBe(0);
  await finishRetry(app, posts[1]!, "500");
  expect(app.text()).toContain(errorText("internal"));
  await press(app, "Back");
  expect(said()).toBe(1);
});

test.each(phones)("a failed retry after leaving the form adds no second receipt (%s)", async (os) => {
  const q = await openForm(os, "message");
  const { app, posts, said } = q;
  await timeOutFirst(q);
  await press(app, "Send report");
  expect(posts).toHaveLength(2);
  await press(app, "Back");
  posts[0]!.resolve(ok());
  await app.pass();
  expect(said()).toBe(1);
  await finishRetry(app, posts[1]!, "500");
  expect(said()).toBe(1);
});

test("an inherited success closes a profile form reopened while the retry is pending", async () => {
  const q = await openForm("ios", "profile", "He wrote this");
  const { app, posts, said } = q;
  await timeOutFirst(q);
  await press(app, "Send report");
  expect(posts).toHaveLength(2);
  posts[0]!.resolve(ok());
  await app.pass();
  expect(said()).toBe(1);
  expect(app.text()).not.toContain("What is the problem?");
  await press(app, "Report");
  expect(app.text()).toContain("What is the problem?");
  await finishRetry(app, posts[1]!, "500");
  expect(app.text()).not.toContain("What is the problem?");
  expect(said()).toBe(1);
});

test.each(phones)("an own 204 says thanks and closes the profile form (%s)", async (os) => {
  const { app, posts, said } = await openForm(os, "profile");
  await press(app, "Send report");
  expect(posts).toHaveLength(1);
  posts[0]!.resolve(ok());
  await app.pass();
  expect(said()).toBe(1);
  expect(visibleThanks(app)).toBe(true);
  expect(action(app, "Send report")).toBeUndefined();
});

test.each(phones)("a failed retry without an accepted report says the failure only (%s)", async (os) => {
  const q = await openForm(os, "message");
  const { app, posts, said } = q;
  await timeOutFirst(q);
  await press(app, "Send report");
  expect(posts).toHaveLength(2);
  await finishRetry(app, posts[1]!, "500");
  expect(app.text()).toContain(errorText("internal"));
  expect(action(app, "Send report")).toBeDefined();
  await press(app, "Back");
  expect(said()).toBe(0);
});

test("F-T-048-796: iOS does not repeat thanks after a cover comes and goes", async () => {
  const { app, cover, posts, said } = await openForm("ios", "message");
  await press(app, "Send report");
  expect(posts).toHaveLength(1);
  await press(app, "Back");
  posts[0]!.resolve(ok());
  await app.pass();
  expect(said()).toBe(1);
  expect(visibleThanks(app)).toBe(true);
  await cover();
  expect(visibleThanks(app)).toBe(false);
  await press(app, "Not now");
  expect(visibleThanks(app)).toBe(true);
  expect(said()).toBe(1);
});
