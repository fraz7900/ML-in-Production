/**
 * T-033 S3c (D-342): the sign-in belongs to the running app, not to a screen. A screen can be taken down and built
 * again at any moment; what is under way ends normally, nothing runs twice, and nobody signed out comes back (D-338).
 */
import { AppState } from "react-native";

import App, { AppRoot } from "../App";
import { SIGN_OUT_UNCONFIRMED_TEXT } from "../src/session/authController";
import { SessionStore, type StoredSession } from "../src/session/sessionStore";
import type { SessionScope } from "../src/sync/sessionScope";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, HOUR, iso, KEY } from "../test-support/pr200";
import { mountShimmed } from "../test-support/reactShim";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

const mockCleanup: (() => void)[] = [];
jest.mock("react", () => {
  const hooks = (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(
    jest.requireActual("react"),
  ) as unknown as typeof import("react");
  return {
    ...hooks,
    useEffect: (effect: () => unknown) =>
      hooks.useEffect(() => {
        const cleanup = effect();
        if (typeof cleanup === "function") mockCleanup.push(cleanup as () => void);
      }),
  };
});
jest.mock("../src/config", () => ({
  ...(jest.requireActual("../src/config") as object),
  loadBackendOrigins: () => ({ ok: true, http: "https://api.example.test", ws: "wss://api.example.test" }),
}));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type Element = { props: Record<string, unknown> };
type Reply = (url: string, init: RequestInit) => Promise<Response>;

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const unanswered = () => new Response(null, { status: 503 });
const registered = () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201);
const signedInAs = (days: number): StoredSession => ({ ...sessionOf("A"), expiresAt: iso(Date.now() + days * DAY) });
const storedAccount = (storage: ReturnType<typeof memoryStorage>): string | null => {
  const saved = storage.data.get(KEY);
  return saved === undefined ? null : (JSON.parse(saved) as StoredSession).accountId;
};

/** One running app: one store and one fetch, and as many screens as the test shows one after another. */
function phone(reply: Reply, stored?: StoredSession) {
  const storage = memoryStorage({
    "yaarian.installId": INSTALL_ID,
    ...(stored === undefined ? {} : { [KEY]: JSON.stringify(stored) }),
  });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const sent: string[] = [];
  const fetchImpl = ((url: string, init: RequestInit) => {
    sent.push(`${init.method} ${url.slice(ORIGINS.http.length)}`);
    return reply(url, init);
  }) as unknown as typeof fetch;
  const props = { origins: ORIGINS, store, fetchImpl };
  const show = async () => {
    const root = mountShimmed(AppRoot as unknown as (p: object) => Element, props);
    root.render();
    const cleanups = mockCleanup.splice(0).reverse();
    await flush();
    const now = () => root.render().props;
    return {
      now,
      submit: () => (now().onSubmit as (form: typeof REGISTER_FORM) => void)(REGISTER_FORM),
      signOut: () => (now().onSignOut as () => void)(),
      leave: () => cleanups.forEach((cleanup) => cleanup()),
    };
  };
  const renewals = () => sent.filter((line) => line === "POST /v1/session/renew").length;
  return { storage, store, props, show, renewals };
}

let removed: jest.Mock;

beforeEach(() => {
  removed = jest.fn();
  jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation(() => ({ remove: removed }) as unknown as ReturnType<typeof AppState.addEventListener>);
});

afterEach(() => {
  mockCleanup.length = 0;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const fakeTime = () => jest.useFakeTimers({ now: BASE, doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });


function action(screen:any,label:string) {
  const child=screen.now().children.find((el:any)=>el.props.label===label);
  expect(child).toBeDefined();
  return child.props.onPress;
}
test("two enabled submissions before either root rerenders",async()=>{
  const a=deferred<Response>(), b=deferred<Response>();
  let posts=0;
  const p=phone(async()=>++posts===1?a.promise:b.promise);
  const one=await p.show(), two=await p.show();
  const left=one.now(),right=two.now();
  expect([left.busy,right.busy]).toEqual([false,false]);
  left.onSubmit(REGISTER_FORM); right.onSubmit(REGISTER_FORM);two.leave();
  await flush();
  b.resolve(jsonResponse({error:"conflict"},409)); await flush();
  const busy=one.now().busy;
  a.resolve(registered());await flush();
  expect({busy,signed:!!one.now().session}).toEqual({busy:true,signed:true});
});
test("overlapping storage error actions with a failed erase",async()=>{
  const p=phone(async()=>unanswered(),signedInAs(30));
  const get=p.storage.getItem, set=p.storage.setItem,del=p.storage.deleteItem;
  let unreadable=true;
  p.storage.getItem=async k=>{if(unreadable && k===KEY)throw Error("read");return get(k)};
  const one=await p.show(),two=await p.show();
  const erase=action(one,"Sign in again"),retry=action(two,"Try again");
  unreadable=false;
  p.storage.setItem=async(k,v)=>{if(k==="yaarian.cleanup")throw Error("write");return set(k,v)};
  p.storage.deleteItem=async k=>{if(k===KEY)throw Error("erase");return del(k)};
  erase();retry();two.leave();await flush();await flush();
  expect({first:!!one.now().session,renewals:p.renewals()}).toEqual({first:false,renewals:0});
});

