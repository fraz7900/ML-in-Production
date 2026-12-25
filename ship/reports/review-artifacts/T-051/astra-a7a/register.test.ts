// Review only, T-051 H11: the registration in the real AppRoot, against a small copy of the server's rules (H10, 5e8378fe).
import * as React from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import { SessionStore } from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import * as account from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/invitationTexts";
import { UPDATE_TEXT } from "../../projects/yaarian/apps/mobile/src/viewmodel/updateTexts";
import { memoryStorage } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
import { mount, turn } from "./mount";
import { INSTALL_ID, KEY, ORIGINS, deferred, jsonResponse, sessionOf } from "./world";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const realSocket = globalThis.WebSocket;
class Socket { onopen = null; onmessage = null; onclose = null; onerror = null; protocol = "yaarian.v1"; close() {} }
const logged: string[] = [];
const said: string[] = [];
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  logged.length = 0;
  said.length = 0;
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
  for (const how of ["log", "warn", "error", "info", "debug"] as const) jest.spyOn(console, how).mockImplementation((...parts) => void logged.push(parts.map(String).join(" ")));
});
afterEach(() => { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; });

const CODE = "7K3MQ9ZT0V1XB4HD"; // pragma: allowlist secret
const TYPED = "7k3m-q9zt-0v1x-b4hd";
const VALUE = "v".repeat(43);
const no = (status: number, error: string, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error }), { status, headers });
const needs = () => no(403, "invitation_required");
const made = () => jsonResponse({ ...sessionOf("B"), ageAssurance: "declared" }, 201);
const offline = () => Promise.reject(new Error("offline"));
type Answer = () => Response | Promise<Response>;

async function phone(...answers: Answer[]) {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID });
  const sent: { handle: string; close: string | null; code: string | null; body: string }[] = [];
  const others: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    expect(headers.get("Client-Version")).toBe(require("../../projects/yaarian/apps/mobile/src/config").APP_VERSION);
    if (url.endsWith("/v1/catalog")) return jsonResponse({interests:["music"],languages:["en"]});
    if (!url.endsWith("/v1/accounts")) { others.push(`${url} ${JSON.stringify(init)}`); return jsonResponse({ items: [] }); }
    sent.push({ handle: JSON.parse(init.body as string).handle, close: headers.get("Close-Account"), code: headers.get("Invitation-Code"), body: init.body as string });
    return (answers.shift() ?? made)();
  }) as unknown as typeof fetch;
  const store = new SessionStore(storage, () => INSTALL_ID);
  const element = React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" });
  const screen = mount(element);
  await turn();
  const put = async (label: string, text: string) => { screen.field(label)!.props.onChangeText(text); await turn(); };
  const code = async (text: string) => put(words.INVITATION_LABEL, text);
  const switches = () => screen.hosts().filter((host) => typeof host.props.onChange === "function" && host.props.accessibilityRole === "switch");
  const flip = async (index: number) => { switches()[index]!.props.onChange({ nativeEvent: { value: true, target: 1 } }); await turn(); };
  const fill = async () => { await put("Choose a handle", "chai_lover"); await flip(0); await flip(1); };
  const go = async () => { screen.tap("Continue"); await turn(); };
  const yes = async () => { await new Promise((resolve) => setTimeout(resolve, 520)); screen.tap(account.CLOSE_AND_MAKE); await turn(); };
  const codes = () => sent.map((one) => one.code);
  const shows = (text: string) => screen.text().includes(text);
  const asksCode = () => screen.field(words.INVITATION_LABEL) !== undefined;
  return { store, fetchImpl, screen, sent, others, storage, element, put, code, fill, go, yes, codes, shows, asksCode };
}


it.each([400,409,500,503])("246 invitation field only after 403, not %i",async status=>{
 const t=await phone(()=>no(status,"invitation_required"));
 await t.fill(); await t.go(); expect(t.sent.length).toBe(1);
 const asked=t.asksCode(); t.screen.render(null); expect(asked).toBe(false);
});
it("registration forgets the update error on rollback",async()=>{
 const t=await phone(()=>no(403,"client_too_old")); await t.fill(); await t.go();
 expect(t.shows(UPDATE_TEXT)).toBe(true);
 const owner=require("../../projects/yaarian/apps/mobile/src/session/appOwner").appOwnerFor(t.store,{origins:ORIGINS,fetchImpl:t.fetchImpl});
 // public catalog ordinary response
 owner.update.front(); await turn(); expect(t.shows(UPDATE_TEXT)).toBe(false);
 const stale=t.shows("Please update Yaarian."); t.screen.render(null); expect(stale).toBe(false);
});
it("first try, conflict, lost yes, confirmation again and success",async()=>{
 const ask=()=>no(409,"conflict",{"Existing-Account":VALUE});
 const t=await phone(needs,ask,offline,ask,made); await t.fill(); await t.go(); await t.code(TYPED); await t.go(); await t.yes();
 await t.go(); await t.yes(); await turn();
 expect(t.sent.map(r=>r.close)).toEqual([null,null,VALUE,VALUE,VALUE]);
 expect(t.codes()).toEqual([null,CODE,CODE,CODE,CODE]);
 expect(t.storage.data.has(KEY)).toBe(true); t.screen.render(null);
});
it("247 the invitation remains readable on background",async()=>{
 const callbacks=new Set<any>();
 jest.spyOn(AppState,"addEventListener").mockImplementation(((_,f)=>{ callbacks.add(f);return {remove:()=>callbacks.delete(f)}; }) as any);
 const t=await phone(needs); await t.fill(); await t.go(); await t.code(TYPED);
 for(const f of callbacks) f("background"); await turn();
 const field=t.screen.field(words.INVITATION_LABEL)!;
 expect(field.props.value).toBe(TYPED); expect(field.props.secureTextEntry).toBeFalsy();
 expect(JSON.stringify([...t.storage.data.values()])).not.toContain(TYPED);
 t.screen.render(null); t.screen.render(t.element); await turn();
 expect(t.screen.field(words.INVITATION_LABEL)!.props.value).toBe("");
 t.screen.render(null);
});
it("question, Android back and late Yes, new handle then process death",async()=>{
 const {BackHandler}=require("react-native");
 const backs=new Set<any>();
 jest.replaceProperty(Platform,"OS","android");
 jest.spyOn(BackHandler,"addEventListener").mockImplementation(((_,f)=>{ backs.add(f);return {remove:()=>backs.delete(f)}; }) as any);
 const ask=()=>no(409,"conflict",{"Existing-Account":VALUE});
 const t=await phone(needs,ask,()=>no(409,"conflict"),offline);
 await t.fill();await t.go();await t.code(TYPED);await t.go();
 expect(backs.size).toBe(1);await new Promise(r=>setTimeout(r,520));
 expect([...backs][0]()).toBe(true);t.screen.tap(account.CLOSE_AND_MAKE);await turn();
 expect(backs.size).toBe(0);expect(t.sent.length).toBe(2);
 await t.go();expect(t.shows(account.HANDLE_TAKEN_TEXT)).toBe(true);
 await t.put("Choose a handle","other_name");await t.go();
 expect(t.codes()).toEqual([null,CODE,CODE,CODE]);expect(t.sent.every(x=>x.close===null)).toBe(true);
 t.screen.render(null);
 const next=mount(React.createElement(AppRoot,{origins:ORIGINS,store:new SessionStore(t.storage,()=>INSTALL_ID),fetchImpl:t.fetchImpl,environment:"test"})); await turn();
 expect(next.field(words.INVITATION_LABEL)).toBeUndefined();expect(next.errors).toEqual([]);next.render(null);
});
