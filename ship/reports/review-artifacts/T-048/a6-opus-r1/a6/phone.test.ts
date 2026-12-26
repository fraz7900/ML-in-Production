// Review only, T-048 S5c and T-051 H11b, round 2: the registration as a whole in the real AppRoot, React's own effects.
import * as React from "react";
import { AccessibilityInfo, AppState, BackHandler, Platform } from "react-native";

import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import { appOwnerFor } from "../../projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import * as account from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/invitationTexts";
import { memoryStorage } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
import { mount, turn } from "./mount";
import { INSTALL_ID, KEY, ORIGINS, deferred, jsonResponse, sessionOf } from "./world";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const realSocket = globalThis.WebSocket;
class Socket { onopen = null; onmessage = null; onclose = null; onerror = null; protocol = "yaarian.v1"; close() {} }
const said: string[] = [];
let back: (() => boolean)[] = [];
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  said.length = 0;
  back = [];
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_: string, heard: () => boolean) => {
    back.push(heard);
    return { remove: () => void (back = back.filter((one) => one !== heard)) };
  }) as never);
});
afterEach(() => { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; });

const CODE = "7K3MQ9ZT0V1XB4HD"; // pragma: allowlist secret
const CODE2 = "ABCDEFGHJKMNPQRS"; // pragma: allowlist secret
const VALUE = "v".repeat(43);
const no = (status: number, error: string, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error }), { status, headers });
const needs = () => no(403, "invitation_required");
const asksFor = (value: string) => () => no(409, "conflict", { "Existing-Account": value });
const taken = () => no(409, "conflict");
const made = () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201);
const offline = () => Promise.reject(new Error("offline"));
type Answer = () => Response | Promise<Response>;
interface Sent { handle: string; close: string | null; code: string | null }

async function phone(...answers: Answer[]) {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const sent: Sent[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    if (init.method === "DELETE") return new Response(null, { status: 204 });
    if (!url.endsWith("/v1/accounts")) return jsonResponse({ items: [] });
    sent.push({ handle: JSON.parse(init.body as string).handle, close: headers.get("Close-Account"), code: headers.get("Invitation-Code") });
    return (answers.shift() ?? made)();
  }) as unknown as typeof fetch;
  const store = new SessionStore(storage, () => INSTALL_ID);
  const element = React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" });
  const screen = mount(element);
  await turn();
  const { auth } = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const put = async (label: string, text: string) => { screen.field(label)!.props.onChangeText(text); await turn(); };
  const code = (text: string) => put(words.INVITATION_LABEL, text);
  const handle = (text: string) => put("Choose a handle", text);
  const switches = () => screen.hosts().filter((host) => typeof host.props.onChange === "function" && host.props.accessibilityRole === "switch");
  const flip = async (index: number) => { switches()[index]!.props.onChange({ nativeEvent: { value: true, target: 1 } }); await turn(); };
  const fill = async (name = "chai_lover") => { await handle(name); await flip(0); await flip(1); };
  const go = async () => { screen.tap("Continue"); await turn(); };
  const wait = () => new Promise((resolve) => setTimeout(resolve, 520));
  const yes = async () => { await wait(); screen.tap(account.CLOSE_AND_MAKE); await turn(); };
  const shows = (text: string) => screen.text().includes(text);
  const asks = () => shows(account.EXISTING_ACCOUNT_TEXT);
  const pressable = (label: string) => { const host = screen.button(label); return host !== undefined && host.props.accessibilityState?.disabled !== true; };
  const open = () => ({
    handle: screen.field("Choose a handle")!.props.editable !== false,
    code: screen.field(words.INVITATION_LABEL)?.props.editable !== false,
    switches: switches().map(({ props }) => props.disabled !== true && props.enabled !== false),
  });
  const live = () => screen.hosts().filter(({ props }) => props.accessibilityLiveRegion === "polite" || props["aria-live"] === "polite");
  return { screen, sent, answers, storage, element, auth, put, code, handle, fill, go, yes, wait, shows, asks, pressable, open, live, switches };
}


it("423 Android save resolves although the write does not reach durable storage",async()=>{
 const t=await phone(made);
 t.storage.setItem=async()=>{};
 await t.fill();await t.go();await t.auth.settled();
 const state=t.auth.getView();
 const restored=await new SessionStore(t.storage).load();
 t.screen.render(null);
 expect([state.saveStatus,!!restored]).toEqual(["failed",false]);
});
it("446 two lost replies and a taken handle followed by another account",async()=>{
 const other="y".repeat(43);
 const t=await phone(asksFor(VALUE),offline,offline,taken,asksFor(other),asksFor(other),made);
 await t.fill();await t.go();expect(t.asks()).toBe(true);
 await t.yes();await t.go();await t.go();
 expect(t.shows(account.HANDLE_TAKEN_TEXT)).toBe(true);
 await t.handle("new_name");await t.go();expect(t.asks()).toBe(true);
 t.screen.tap(account.GO_BACK);await turn();
 expect(t.screen.field("Choose a handle").props.value).toBe("new_name");
 await t.go();expect(t.asks()).toBe(true);
 await t.yes();
 expect(t.sent.map(a=>a.close)).toEqual([null,VALUE,VALUE,VALUE,VALUE,VALUE,other]);
 expect(t.storage.data.has(KEY)).toBe(true);
 expect(t.screen.errors).toEqual([]);
 t.screen.render(null);
});
it("447 contradictory statuses speak as if definitive",async()=>{
 const t=await phone(()=>no(503,"suspended"),()=>no(500,"conflict"),()=>no(400,"rate_limited"));
 await t.fill();await t.go();
 const barred=t.shows(account.BARRED_PHONE_TEXT);
 await t.go();const taken=t.shows(account.HANDLE_TAKEN_TEXT);
 await t.go();const limited=t.shows(account.TOO_MANY_TEXT);
 t.screen.render(null);
 expect([barred,taken,limited]).toEqual([false,false,false]);
});
it("448 a yes that gets no answer blocks even a replacement screen for an hour",async()=>{
 const result=deferred<Response>();
 const t=await phone(asksFor(VALUE),()=>result.promise);
 await t.fill();await t.go();await t.yes();
 expect(t.sent[1].close).toBe(VALUE);
 t.screen.render(null);
 const other=mount(t.element);await turn();
 jest.useFakeTimers({doNotFake:["setImmediate","nextTick","queueMicrotask"]});
 try{
   await jest.advanceTimersByTimeAsync(3600000);
   const busy=t.auth.getView().busy;
   result.reject(new Error("offline"));await jest.advanceTimersByTimeAsync(0);
   other.render(null);
   expect(busy).toBe(false);
 }finally{jest.useRealTimers()}
});
it("449 only the screen which got a question can confirm it, the other can submit without a value",async()=>{
 const t=await phone(asksFor(VALUE),asksFor(VALUE),taken,asksFor(VALUE));
 const second=mount(t.element);await turn();
 await t.fill();await t.go();expect(t.asks()).toBe(true);
 second.field("Choose a handle").props.onChangeText("green_tea");await turn();
 for(const index of [0,1]){
 const switches=second.hosts().filter(h=>typeof h.props.onChange==="function"&&h.props.accessibilityRole==="switch");
 switches[index].props.onChange({nativeEvent:{value:true,target:1}});await turn();
 }
 second.tap("Continue");await turn();
 expect(second.text()).toContain(account.EXISTING_ACCOUNT_TEXT);
 await t.yes();expect(t.shows(account.HANDLE_TAKEN_TEXT)).toBe(true);
 second.tap(account.GO_BACK);await turn();second.tap("Continue");await turn();
 expect(t.sent.map(a=>a.close)).toEqual([null,null,VALUE,null]);
 expect(t.sent[2].handle).toBe("chai_lover");
 second.render(null);t.screen.render(null);
});
it("450 two replies lost after commit replace only the empty successor on retry",async()=>{
 let generation=0;
 const make=()=>{generation++;return generation<=2?offline():made()};
 const t=await phone(asksFor(VALUE),make,make,make);
 await t.fill();await t.go();await t.yes();await t.go();await t.go();
 expect(generation).toBe(3);
 expect(t.sent.map(a=>a.close)).toEqual([null,VALUE,VALUE,VALUE]);
 expect(t.storage.data.has(KEY)).toBe(true);
 t.screen.render(null);
});
