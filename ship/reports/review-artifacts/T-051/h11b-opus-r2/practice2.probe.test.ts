// Review only, F-T-048-371 and F-T-051-43 with practice switched on: card, panel, question, notice, back; React's own effects.
import * as React from "react";
import { AccessibilityInfo, AppState, BackHandler, Platform } from "react-native";

import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import { appOwnerFor } from "../../projects/yaarian/apps/mobile/src/session/appOwner";
import { SessionStore } from "../../projects/yaarian/apps/mobile/src/session/sessionStore";
import * as account from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import * as texts from "../../projects/yaarian/apps/mobile/src/viewmodel/practiceTexts";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/updateTexts";
import { req } from "../../projects/yaarian/apps/mobile/test-support/askHarness";
import { memoryStorage } from "../../projects/yaarian/apps/mobile/test-support/storageFakes";
import { mount, turn, type Host } from "./mount";
import { FRIEND, INSTALL_ID, KEY, ME, ORIGINS, deferred, jsonResponse, sessionOf } from "./world";

jest.mock("../../projects/yaarian/apps/mobile/src/calls/rollout", () => ({ ...(jest.requireActual("../../projects/yaarian/apps/mobile/src/calls/rollout") as object), PRACTICE_SCREENS_ENABLED: true }));
jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: () => "11111111-1111-4111-8111-111111111111" }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

class Socket { onopen = null; onmessage = null; onclose = null; onerror = null; protocol = "yaarian.v1"; close() {} }
const said: string[] = [];
let back: (() => boolean)[] = [];
const realSocket = globalThis.WebSocket;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  said.length = 0; back = [];
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AccessibilityInfo, "announceForAccessibility").mockImplementation((text) => void said.push(text));
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
  jest.spyOn(BackHandler, "addEventListener").mockImplementation(((_: string, heard: () => boolean) => {
    back.push(heard);
    return { remove: () => void (back = back.filter((one) => one !== heard)) };
  }) as never);
});
afterEach(() => { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; });

const pass = async (ms: number) => { await new Promise((resolve) => setTimeout(resolve, ms)); await turn(); };

async function app() {
  const now = Date.now();
  const request = req({ requester: FRIEND, recipient: ME, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + 55_000).toISOString() } as never);
  const server = { old: false, items: [request] as unknown[] };
  const lines: string[] = [];
  const answers = new Map<string, () => Response | Promise<Response>>([
    ["GET /v1/me/profile", () => jsonResponse({ accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] })],
    ["GET /v1/catalog", () => jsonResponse({ interests: ["music"], languages: ["en"], introPrompts: [] })],
    ["GET /v1/me/practice", () => jsonResponse({ state: "ready" })],
    ["GET /v1/talk-requests", () => jsonResponse({ items: server.items })],
    [`GET /v1/talk-requests/${request.id}`, () => jsonResponse(request)],
    [`GET /v1/profiles/${FRIEND}`, () => jsonResponse({ accountId: FRIEND, handle: "calm_fox", interests: ["music"], languages: ["en"] })],
  ]);
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const line = `${init.method} ${url.slice(ORIGINS.http.length)}`;
    lines.push(line);
    if (server.old && line === "GET /v1/catalog") return jsonResponse({ error: "client_too_old" }, 403);
    return answers.get(line)?.() ?? jsonResponse({ items: [] });
  }) as unknown as typeof fetch;
  const store = new SessionStore(memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify({ ...sessionOf("A"), accountId: ME }) }), () => INSTALL_ID);
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  const screen = mount(React.createElement(AppRoot, { origins: ORIGINS, store, fetchImpl, environment: "test" }));
  await turn(); await turn(); await pass(1_300);
  const tooOld = async () => { server.old = true; await owner.api.getCatalog().catch(() => undefined); await turn(); };
  const press = async (label: string) => { screen.tap(label); await turn(); await turn(); };
  const pressBack = async () => { const taken = back.length > 0 && back.at(-1)!(); await turn(); return taken; };
  return { screen, owner, server, answers, lines, tooOld, press, pressBack, request };
}
type App = Awaited<ReturnType<typeof app>>;
function reach({ screen }: App, os: "ios" | "android" | "finger" = "ios"): string[] {
  const buttons: string[] = [];
  const walk = (host: Host | string, hidden: boolean): void => {
    if (typeof host === "string") return;
    const { props } = host;
    const styles = [props.style].flat(9).filter(Boolean) as { display?: string }[];
    const mine = os === "ios" ? props.accessibilityElementsHidden === true : os === "android" ? props.importantForAccessibility === "no-hide-descendants" : props.pointerEvents === "none";
    const now = hidden || mine || styles.some(({ display }) => display === "none");
    if (!now && typeof (props.onClick ?? props.onPress) === "function") buttons.push(screen.words(host).trim());
    host.children.forEach((child) => walk(child, now));
  };
  walk(screen.hosts()[0]!, false);
  return buttons;
}

it("the card under the question and under the notice: out of reach for all three, silent, and back as it was", async () => {
  const t = await app();
  expect(reach(t)).toContain(texts.YES_BUTTON);
  const before = reach(t);
  await t.press("Settings");
  await t.press("Sign out on this phone");
  for (const os of ["ios", "android", "finger"] as const) expect([os, reach(t, os)]).toEqual([os, [account.STAY_SIGNED_IN, account.SIGN_OUT_FOR_GOOD]]);
  expect(back).toHaveLength(1);
  await t.pressBack();
  expect([reach(t).includes(texts.YES_BUTTON), back.length]).toEqual([true, 0]);
  await t.press("Friends");
  await t.tooOld();
  for (const os of ["ios", "android", "finger"] as const) expect([os, reach(t, os)]).toEqual([os, [words.NOT_NOW]]);
  await t.pressBack();
  expect(reach(t)).toEqual(before);
  expect(t.lines.filter((line) => line.startsWith("POST") && !line.includes("/session"))).toEqual([]);
}, 20_000);

it("the panel, then the notice: back is `Not now`, the next back closes the panel, the next leaves", async () => {
  const t = await app();
  await t.press(texts.REPORT_OR_BLOCK);
  expect(back).toHaveLength(1);
  await t.tooOld();
  expect([reach(t), back.length]).toEqual([[words.NOT_NOW], 1]);
  await t.pressBack();
  expect([t.owner.update.getState(), reach(t).includes("Send report") || reach(t).includes(texts.CLOSE), back.length]).toEqual(["lifted", true, 1]);
  expect(await t.pressBack()).toBe(true);
  expect([reach(t).includes("Settings"), back.length]).toEqual([true, 0]);
  expect(await t.pressBack()).toBe(false);
}, 20_000);

it("a report from the panel that is answered under the notice is not said there", async () => {
  const t = await app();
  await t.press(texts.REPORT_OR_BLOCK);
  await t.press("Report");
  await t.press("Harassment");
  const reply = deferred<Response>();
  t.answers.set("POST /v1/reports", () => reply.promise);
  await t.press("Send report");
  expect(t.lines).toContain("POST /v1/reports");
  await t.tooOld();
  const from = said.length;
  reply.resolve(jsonResponse({ error: "internal" }, 500)); await turn(); await turn();
  expect(said.slice(from)).toEqual([]);
  expect(said.filter((text) => text.includes(words.UPDATE_TEXT))).toHaveLength(1);
}, 20_000);
