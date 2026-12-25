// Review only, S2a3: the real AppRoot with the real controller, client and scope; React's own effects; the phone's own clock.
import * as React from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import { SIGN_OUT_WARNING } from "../../projects/yaarian/apps/mobile/src/viewmodel/suspendedTexts";
import { mount, turn } from "./mount";
import { KEY, ORIGINS, deferred, jsonResponse, suspendedUntil, world } from "./world";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const said: string[] = [];
const realSocket = globalThis.WebSocket;
class Socket { onopen = null; onmessage = null; onclose = null; onerror = null; protocol = "yaarian.v1"; close() {} }
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  said.length = 0;
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
});
afterEach(() => { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; });

async function app() {
  const w = await world();
  const screen = mount(React.createElement(AppRoot, { origins: ORIGINS, store: w.store, fetchImpl: w.fetchImpl, environment: "test" }));
  await turn();
  return { w, screen, busy: () => screen.button("Check again")?.props.accessibilityState };
}
const NOW = "Your account is suspended.\nReason: advertising or unwanted messages.";
const pass = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

it("Check again in the real app: busy until the answer, one question, the same words said once more", async () => {
  const { w, screen, busy } = await app();
  await w.refused(); await turn();
  expect(said).toEqual([NOW]);
  const wait = deferred<Response>();
  w.server.status = () => wait.promise;
  const at = w.sent.length;
  screen.tap("Check again"); await turn();
  expect(busy()).toEqual({ busy: true, disabled: true });
  expect(w.lines(at)).toEqual(["GET /v1/account/status"]);
  wait.resolve(jsonResponse(suspendedUntil(null))); await turn(); await turn();
  expect([busy(), said]).toEqual([{ busy: false, disabled: false }, [NOW, NOW]]);
  w.server.status = () => jsonResponse({ error: "internal" }, 503);
  screen.tap("Check again"); await turn(); await turn();
  expect([busy(), said.length, said[2]]).toEqual([{ busy: false, disabled: false }, 3, `${NOW}\nWe can't load the details right now.`]);
  screen.tap("Check again"); await turn(); await turn();
  expect([said.length, said[3]]).toEqual([4, said[2]]); // again none: said once more
  expect(screen.errors).toEqual([]);
});

it("sign-out while a question is out: gone at once, nothing said afterwards, the late answer bars nobody", async () => {
  const { w, screen } = await app();
  await w.refused(); await turn();
  const wait = deferred<Response>();
  w.server.status = () => wait.promise;
  screen.tap("Check again"); await turn();
  screen.tap("Sign out"); await turn();
  screen.tap("Yes, sign out"); // a double tap on the phone's own clock
  await turn();
  expect([w.auth.getView().state.kind, w.storage.data.has(KEY)]).toEqual(["signedIn", true]);
  await pass(520);
  said.length = 0;
  screen.tap("Yes, sign out"); await turn(); await turn();
  expect([w.auth.getView().state.kind, w.storage.data.has(KEY)]).toEqual(["signedOut", false]);
  wait.resolve(jsonResponse(suspendedUntil(null))); await turn(); await turn();
  expect([w.auth.getView().barred, said, screen.errors]).toEqual([null, [], []]);
  expect(w.lines().filter((line) => line === "DELETE /v1/session")).toHaveLength(1);
});

it("the answer 'active' while the warning stands opens the app; suspended again, the screen begins at its first step", async () => {
  const { w, screen } = await app();
  await w.refused(); await turn();
  const wait = deferred<Response>();
  w.server.status = () => wait.promise;
  screen.tap("Check again"); await turn();
  screen.tap("Sign out"); await turn();
  expect(screen.text()).toContain(SIGN_OUT_WARNING);
  w.server.barred = false;
  wait.resolve(jsonResponse({ status: "active" })); await turn(); await turn();
  expect([w.auth.getView().barred, screen.text().includes(SIGN_OUT_WARNING), w.storage.data.has(KEY)]).toEqual([null, false, true]);
  w.server.status = () => jsonResponse(suspendedUntil(null));
  await w.refused(); await turn();
  expect(screen.text()).toBe(`Yaarian${NOW}Check againSign out`);
  expect(screen.errors).toEqual([]);
});

it("android: does the state itself come into a live view that was there before? By a 403, and by a question of an open app", async () => {
  jest.replaceProperty(Platform, "OS", "android");
  for (const how of ["403", "question"]) {
    const { w, screen } = await app();
    const live = () => screen.hosts().filter((h) => h.props.accessibilityLiveRegion === "polite").map((h) => `${h.id}:${screen.words(h)}`);
    const steps: string[][] = [];
    const note = () => { const now = live(); if (JSON.stringify(now) !== JSON.stringify(steps[steps.length - 1])) steps.push(now); };
    const stop = w.auth.subscribe(() => queueMicrotask(note));
    if (how === "403") {
      const wait = deferred<Response>();
      w.server.status = () => wait.promise;
      await w.refused(); await turn(); note();
      wait.resolve(jsonResponse(suspendedUntil(null)));
    } else await w.auth.checkAccount();
    await turn(); note();
    stop();
    console.log("android,", how, JSON.stringify(steps));
  }
});
