/**
 * Cases 401 and 410 of the stopped Astra review of T-033 S3b (D-338), taken over with only the types changed (lint).
 * All transport and storage are in memory.
 * S3c (D-342): one store and one fetch for both screens, as in the running app; the second screen sends no renewal
 * of its own, so the record of which screen sent one is gone. "Nobody signed out comes back" is unchanged.
 */
import { AppState } from "react-native";
import { AppRoot } from "../App";
import { SessionStore } from "../src/session/sessionStore";
import { mountShimmed } from "../test-support/reactShim";
import { flush } from "../test-support/mediaFakes";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { app, BASE, DAY, iso, KEY, hangs } from "../test-support/pr200";
import { sessionOf, memoryStorage } from "../test-support/storageFakes";

import { REGISTER_FORM } from "../test-support/scopeHarness";
import { askSignOut } from "../test-support/signOut";
const mockCleanup: Array<() => void> = [];
type Element = { props: { onSignOut: () => void; onSubmit: (form: typeof REGISTER_FORM) => void } };
jest.mock("react", () => {
  const hooks = jest.requireActual("../test-support/reactShim").shimmedReact(jest.requireActual("react"));
  return {...hooks, useEffect: (effect: () => unknown) => hooks.useEffect(() => {
    const cleanup = effect();
    if (typeof cleanup === "function") mockCleanup.push(cleanup as () => void);
  })};
});
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
const seed = (left: number) => ({ ...sessionOf("A"), expiresAt: iso(BASE+left) });
const status = (code: number) => new Response(null,{status:code});
const ok = () => jsonResponse({expiresAt: iso(BASE+365*DAY)},200);
async function start(h:ReturnType<typeof app>) { await h.auth.load(); await flush(); }
afterEach(() => { jest.useRealTimers(); jest.restoreAllMocks(); mockCleanup.length=0; });

test.each([[false,false],[false,true],[true,true]])("401 remount, DELETE confirmed=%s, registered again=%s", async (confirmed,replacement) => {
  jest.useFakeTimers({now:BASE,doNotFake:["nextTick","setImmediate","queueMicrotask"]});
  jest.spyOn(AppState,"addEventListener").mockImplementation(() => ({remove() {}}) as ReturnType<typeof AppState.addEventListener>);
  const storage = memoryStorage({"yaarian.installId": INSTALL_ID, [KEY]:JSON.stringify(seed(DAY))});
  let online=false, deleted=false;
  const store = new SessionStore(storage, () => INSTALL_ID);
  const fetchImpl = async (url:string,init:RequestInit) => {
        if(init.method==="DELETE") {
          deleted=true;
          if(confirmed) return status(204);
          throw new Error("offline");
        }
        if(url.endsWith("/renew")){
          if(!online) throw new Error("offline");
          return confirmed ? status(401) : ok();
        }
        return jsonResponse({...sessionOf("B"),handle:"chai_liker",expiresAt:iso(BASE+365*DAY),ageAssurance:"declared"},201);
  };
  async function mount() {
    const root = mountShimmed(AppRoot as unknown as (props: object) => Element, {origins:{http:"https://api.example.test",ws:"wss://api.example.test"},store,fetchImpl});
    root.render(); await flush();
    return {root, element:root.render()};
  }
  await mount();
  mockCleanup.splice(0).reverse().forEach(cleanup=>cleanup());
  jest.advanceTimersByTime(5000);
  const current=await mount();
  askSignOut(() => current.root.render().props)(); await flush();
  expect(storage.data.has(KEY)).toBe(false);
  expect(deleted).toBe(true);
  online=true;
  if(replacement) {
    current.root.render().props.onSubmit({...REGISTER_FORM,handle:"chai_liker"}); await flush();
    expect(JSON.parse(storage.data.get(KEY)!).accountId===sessionOf("B").accountId).toBe(true);
  }
  jest.advanceTimersByTime(56000); await flush();
  jest.advanceTimersByTime(14000); await flush();
  const saved=storage.data.get(KEY);
  const who = saved === undefined ? "none" : JSON.parse(saved).accountId===sessionOf("A").accountId ? "old" : "new";
  expect(who).toEqual(replacement?"new":"none");
});

test("410 ten-second timeout at start, sixty-five seconds left",async()=>{
  let calls=0;
  let s=0; const h=app({seed:seed(65000),reply:async r=>++calls===1?hangs(r):s>=65?status(401):ok()});
  await start(h);
  for(s=1;s<=71;s++){h.clock.advance(1000);await flush();}
  expect([calls,h.auth.getView().state.kind]).toEqual([2,"signedIn"]);
});
