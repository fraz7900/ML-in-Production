import { mount, type Mounted } from "../test-support/realApp/mount";
import React from "react";
import { AccessibilityInfo, Platform, Text } from "react-native";

import { AppRoot } from "../App";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { REPORT_THANKS_TEXT } from "../src/ui/ReportPanel";
import { CoveredContext } from "../src/ui/Underneath";
import * as kit from "../src/ui/kit";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FRIEND, FRIENDSHIP, INSTALL_ID, ME, jsonResponse, makeMessage } from "../test-support/fixtures";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

const origins = { http: "https://api.example.test", ws: "wss://api.example.test" };
const catalog = { interests: ["music"], languages: ["en"] };
const friend = { accountId: FRIEND, handle: "quiet_owl", ...catalog };
const friendships = { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: friend.handle, since: "2026-12-01T00:00:00.000Z" }] };
const timeout = 31_000;
const event = { nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} };
const ok = () => new Response(null, { status: 204 });
const failed = () => jsonResponse({ error: "internal" }, 500);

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

function visibleThanks(app: Mounted) {
  return app.drawn().filter(({ type, props, words }) =>
    type === Text && props.accessibilityLiveRegion === "polite" && words === REPORT_THANKS_TEXT,
  ).length;
}

type PhoneOS = "ios" | "android";
type Form = "message" | "profile";

function watchThanks(os: PhoneOS) {
  jest.replaceProperty(Platform, "OS", os);
  const announce = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  announce.mockClear();
  const realNotice = kit.Notice;
  let liveUpdates = 0;
  jest.spyOn(kit, "Notice").mockImplementation(function ObserveNotice(props) {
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

async function openReport(os: PhoneOS, words: string, form: Form = "message") {
  const said = watchThanks(os);
  const posts: (ReturnType<typeof deferredResponse> & {body:string})[] = [];
  let status = "active";
  let friendsError: Response | undefined;
  const fetchImpl = (async (url: string, init: RequestInit) => {
    switch (`${init.method} ${new URL(url).pathname}`) {
      case "GET /v1/catalog": return jsonResponse(catalog);
      case "GET /v1/me/profile": return jsonResponse({ ...friend, accountId: ME, handle: "me_here" });
      case "GET /v1/discovery": return jsonResponse({ items: [friend], nextCursor: null });
      case `GET /v1/profiles/${FRIEND}`: return jsonResponse(friend);
      case "GET /v1/friendships": return friendsError ?? jsonResponse(friendships);
      case `GET /v1/friendships/${FRIENDSHIP}/messages`:
        return jsonResponse({ items: [makeMessage("m1", "2026-12-24T00:00:00.000Z", FRIEND),makeMessage("m2","2026-12-24T00:01:00.000Z",FRIEND)] });
      case "GET /v1/account/status":
        if (status === "ended") return jsonResponse({ error: "unauthorized" }, 401);
        return jsonResponse(status === "suspended" ? { status, until: null, reason: "spam" } : { status });
      case "DELETE /v1/session": return ok();
      case "POST /v1/reports": {
        const post = deferredResponse();
        posts.push({...post,body: String(init.body)});
        return post.promise;
      }
      default: return jsonResponse({ items: [] });
    }
  }) as typeof fetch;
  const store = new SessionStore(memoryStorage({
    "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sessionOf("A", ME)),
  }), () => INSTALL_ID);
  const owner = appOwnerFor(store, { origins, fetchImpl });
  const app = mount(React.createElement(AppRoot, { origins, store, fetchImpl, environment: "test" }));
  mounted = app;
  await app.pass();
  const scope = owner.scopes.current()!;
  const outbox = safetyOutboxFor(scope)!;
  const rejectFriends = async (error: string, code: number) => {
    friendsError = jsonResponse({ error }, code);
    await expect(scope.api.listFriends()).rejects.toMatchObject({ code: error });
    friendsError = undefined;
    await app.pass();
  };

  if (form === "profile") {
    await press(app, "Find friends");
    await press(app, "Music");
    await press(app, "Browse");
  }
  const tile = app.find("friend tile", ({ type, props, words }) =>
    typeof type === "string" && typeof props.onClick === "function" && words.includes(friend.handle),
  );
  tile.props.onClick!(event);
  await app.pass(650);
  await message(app,0);
  await press(app, "Harassment");
  if (words !== "") {
    const field = app.find("report words", ({ type, props }) =>
      typeof type === "string" && typeof props.onChangeText === "function",
    );
    field.props.onChangeText!(words);
    await app.pass();
  }

  return {
    app, outbox, posts, said,
    async suspend() {
      status = "suspended";
      await rejectFriends("suspended", 403);
      expect(action(app, "Check again")).toBeDefined();
      expect(action(app, "Settings")).toBeUndefined();
    },
    async lift() {
      status = "active";
      await press(app, "Check again");
      expect(action(app, "Settings")).toBeDefined();
      expect(owner.scopes.current()).toBe(scope);
    },
    async cover() {
      await rejectFriends("client_too_old", 403);
      expect(action(app, "Not now")).toBeDefined();
    },
    async endSession() {
      status = "ended";
      await press(app, "Check again");
      expect(owner.scopes.current()).toBeNull();
    },
    async signOut() {
      await press(app, "Sign out");
      await press(app, "Yes, sign out");
      expect(owner.scopes.current()).toBeNull();
    },
  };
}

const field = (app: Mounted) => app.find("report words", ({type, props}) =>
  typeof type === "string" && typeof props.onChangeText === "function" && props.accessibilityLabel === "What happened? (optional)").props;
async function message(app: Mounted, index: number) {
  const buttons = app.drawn().filter(({type,props,words,touchable}) =>
    touchable && typeof type === "string" && typeof props.onClick === "function" && words === "Report message");
  expect(buttons).toHaveLength(2);
  buttons[index]!.props.onClick!(event);
  await app.pass(700);
  await press(app,"Harassment");
}
for(const os of ["ios","android"] as const) for(const late of [false,true]) for(const replace of [false,true]) {
  test("inherited submission "+os+" late="+late+" replacement="+replace, async()=>{
    const words = "Words in both forms";
    const {app,posts,outbox,said} = await openReport(os,words);
    await press(app,"Back");
    await message(app,1);
    expect(field(app).value).toBe(words);
    await press(app,"Send report");
    expect(posts).toHaveLength(1);
    if(late) await app.pass(timeout);
    await press(app,"Back");
    if(replace){
      await message(app,0);
      field(app).onChangeText!("different");
      await app.pass();
      field(app).onChangeText!(words);
      await app.pass();
      await press(app,"Back");
    }
    expect(outbox.hasOpenForm()).toBe(false);
    posts[0]!.resolve(ok());
    await app.pass(250);
    expect(said()).toBe(1);
    await message(app,1);
    const reopened = field(app).value;
    if(reopened===words) await press(app,"Send report");
    await press(app,"Back");
    await message(app,0);
    expect(field(app).value).toBe(words);
    expect({reopened, count:posts.length, bodies:posts.map(p=>p.body)}).toEqual({reopened:"",count:1,bodies:[posts[0]!.body]});
  });
}
