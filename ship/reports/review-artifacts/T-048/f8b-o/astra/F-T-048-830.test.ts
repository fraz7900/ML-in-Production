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
  const posts: ReturnType<typeof deferredResponse>[] = [];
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
        return jsonResponse({ items: [makeMessage("m1", "2026-12-24T00:00:00.000Z", FRIEND)] });
      case "GET /v1/account/status":
        if (status === "ended") return jsonResponse({ error: "unauthorized" }, 401);
        return jsonResponse(status === "suspended" ? { status, until: null, reason: "spam" } : { status });
      case "DELETE /v1/session": return ok();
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
  await press(app, form === "message" ? "Report message" : "Report");
  await press(app, "Harassment");
  if (words !== "") {
    const field = app.find("report words", ({ type, props }) =>
      typeof type === "string" && typeof props.onChangeText === "function",
    );
    field.props.onChangeText!(words);
    await app.pass();
  }

  return {
    app, outbox, posts, said, scope,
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

import { makeCall } from "../test-support/fixtures";
function input(app: Mounted) {
  return app.find("report words", ({type,props}) => typeof type === "string" && typeof props.onChangeText === "function" && props.accessibilityLabel === "What happened? (optional)").props;
}
for(const os of ["ios","android"] as const) {
  for (const order of ["before Close", "after Close", "retry with Close", "retry control"] as const) {
    test("same message retyped "+order+" "+os, async()=>{
      const words = "The first report.";
      const {app, outbox, posts, said} = await openReport(os,words);
      await press(app,"Send report");
      expect(posts).toHaveLength(1);
      await app.pass(timeout);
      await press(app,"Back");
      expect(outbox.getSnapshot()[0]?.requests).toHaveLength(1);
      if(order.startsWith("retry")) await press(app,"Try again");
      expect(posts).toHaveLength(order.startsWith("retry")?2:1);
      if(order==="after Close" || order==="retry with Close") await press(app,"Close");
      await press(app,"Report message");
      await press(app,"Harassment");
      input(app).onChangeText!("revising");
      await app.pass();
      input(app).onChangeText!(words);
      await app.pass();
      expect(input(app).value).toBe(words);
      if(order==="before Close") await press(app,"Close");
      if(order!=="retry control") expect(outbox.getSnapshot()).toEqual([]);
      posts.at(-1)!.resolve(ok());
      await app.pass(100);
      expect(outbox.getSnapshot()).toEqual([]);
      const state = {field:input(app).value, fallback:outbox.draft(FRIEND)};
      await press(app,"Back");
      expect(said()).toBe(1);
      await press(app,"Report message");
      const reopened = input(app).value;
      const count = posts.length;
      if(reopened===words) {
        await press(app,"Harassment");
        await press(app,"Send report");
      }
      expect({...state, reopened, extraPosts:posts.length-count}).toEqual({field:"",fallback:"",reopened:"",extraPosts:0});
    });
  }
  for(const words of ["", "call details"]) for(const path of ["dismiss","suspend","present"]) {
    test("call 817 "+os+" "+path+" "+words, async()=>{
      const q = await openReport(os,"");
      const {scope,app,posts,outbox,said} = q;
      await press(app,"Back");
      const now = Date.now();
      const call = makeCall({caller:FRIEND,callee:ME,createdAt:new Date(now).toISOString(),ringExpiresAt:new Date(now+60000).toISOString()});
      const eventId = "evt_HHHHHHHHHHHHHHHHHHHHHH";
      scope.bus.publish({v:1,eventId,type:"call.ringing",call} as never);
      await app.pass(1000);
      await press(app,"Report");
      await press(app,"Harassment");
      if(words) { input(app).onChangeText!(words); await app.pass(); }
      await press(app,"Send report");
      expect(posts).toHaveLength(1);
      if(path==="dismiss"){
        scope.bus.publish({v:1,eventId,type:"call.cancelled",callId:call.id} as never);
        await app.pass(1000);
        await press(app,"Close");
        expect(action(app,"Sending…")).toBeUndefined();
      }
      if(path==="suspend") await q.suspend();
      expect(outbox.getReportOnWay()).toBe(true);
      posts[0]!.resolve(ok());
      await app.pass(200);
      if(path==="suspend") await q.lift();
      await app.pass(2000);
      expect([said(),visibleThanks(app),outbox.getReportOnWay()]).toEqual([1,1,false]);
    });
  }
}
