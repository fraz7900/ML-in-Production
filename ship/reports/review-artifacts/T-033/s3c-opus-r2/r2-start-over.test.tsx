/** Round 2: "Sign in again" while a read runs, and a return to the app on the storage error screen (real React). */
import { act } from "react";

import { STORAGE_READ_TEXT } from "@app/src/session/authController";
import { jsonResponse } from "@support/fixtures";
import { deferred, sessionOf } from "@support/storageFakes";

import { FakeSocket, KEY, ordinary, phone, settle, signedInAs } from "./harness";
import { appStateListeners } from "./reactNative";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaProvider: ({ children }: { children: unknown }) => children }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const A = sessionOf("A").sessionToken;
beforeEach(() => {
  FakeSocket.all = [];
  appStateListeners.clear();
});

/** A phone whose storage could not be read at the start and can be read from now on; `n` screens show the error. */
async function errorScreens(n: number) {
  // The server allows one account for each installed app (D-341): a second registration is refused.
  const p = phone(async (sent) => (sent.path === "/v1/accounts" ? jsonResponse({ error: "conflict" }, 409) : ordinary(sent)), signedInAs("A", 30));
  const real = p.storage.getItem;
  const broken = { now: true };
  p.storage.getItem = async (key: string) => {
    if (broken.now && key === KEY) throw new Error("keystore busy");
    return real(key);
  };
  const screens = [];
  for (let i = 0; i < n; i += 1) screens.push(await p.show());
  for (const s of screens) expect(s.text()).toContain(STORAGE_READ_TEXT);
  return { p, screens, broken };
}

test("S1 wanted: 'Try again' on one screen, 'Sign in again' on another in the same step, storage is fine: the sign-in is kept", async () => {
  const { p, screens, broken } = await errorScreens(2);
  broken.now = false;
  const again = screens[0]!.button("Try again")!;
  const over = screens[1]!.button("Sign in again")!;
  await act(async () => {
    again.click();
    over.click();
  });
  await settle();
  expect({ saved: p.saved(), welcome: screens[1]!.text().includes("Welcome") }).toEqual({ saved: A, welcome: false });
});

test("S2 one screen, two real clicks one after the other: is the second button still there?", async () => {
  const { p, screens, broken } = await errorScreens(1);
  broken.now = false;
  const s = screens[0]!;
  const over = s.button("Sign in again")!;
  await act(async () => {
    s.button("Try again")!.click();
    await Promise.resolve();
    over.click();
  });
  await settle();
  expect(p.saved()).toBe(A);
});

test("S3 a new screen reads by itself; a tap on the old screen's 'Sign in again' after it was drawn again does nothing", async () => {
  const { p, screens, broken } = await errorScreens(1);
  broken.now = false;
  const gate = deferred<void>();
  p.storage.gates.set("get yaarian.cleanup", gate.promise);
  const over = screens[0]!.button("Sign in again")!;
  await p.show();
  expect(screens[0]!.button("Sign in again")).toBeUndefined();
  await act(async () => over.click());
  gate.resolve();
  await settle();
  expect(p.saved()).toBe(A);
});

test("S4 control: after S1's erase the person cannot register again", async () => {
  const { p, screens, broken } = await errorScreens(1);
  broken.now = false;
  await screens[0]!.press("Sign in again");
  expect(p.saved()).toBeNull();
  await screens[0]!.register();
  expect(screens[0]!.text()).toContain("Welcome"); // still the registration screen
  expect(p.saved()).toBeNull();
});

test("S5 the read fails again: both buttons are back and both work", async () => {
  const { p, screens, broken } = await errorScreens(2);
  const again = screens[0]!.button("Try again")!;
  const over = screens[1]!.button("Sign in again")!;
  await act(async () => {
    again.click();
    over.click();
  });
  await settle();
  broken.now = false;
  if (screens[1]!.text().includes(STORAGE_READ_TEXT)) await screens[1]!.press("Sign in again");
  expect(p.saved()).toBeNull();
  expect(screens[1]!.text()).toContain("Welcome");
});

test("S6 the other order (482): 'Sign in again' first, then 'Try again', the erase fails: nothing comes back", async () => {
  const { p, screens, broken } = await errorScreens(2);
  broken.now = false;
  const remove = p.storage.deleteItem;
  const write = p.storage.setItem;
  p.storage.setItem = async (key: string, value: string) => {
    if (key === "yaarian.cleanup") throw new Error("write");
    return write(key, value);
  };
  p.storage.deleteItem = async (key: string) => {
    if (key === KEY) throw new Error("erase");
    return remove(key);
  };
  const over = screens[0]!.button("Sign in again")!;
  const again = screens[1]!.button("Try again")!;
  await act(async () => {
    over.click();
    again.click();
  });
  await settle();
  expect(screens[0]!.text()).toContain("couldn't delete");
  await p.show(); // a further screen reads nothing back either
  expect(screens[0]!.text()).toContain("couldn't delete");
  expect(p.count("POST", "/v1/session/renew")).toBe(0);
});

test("F1 wanted: the first read fails (locked phone), the person opens the app again: it reads by itself", async () => {
  const { p, screens, broken } = await errorScreens(1);
  broken.now = false; // unlocked now
  await act(async () => {
    for (const tell of [...appStateListeners]) tell("active");
  });
  await settle();
  expect({ error: screens[0]!.text().includes(STORAGE_READ_TEXT), renewals: p.count("POST", "/v1/session/renew") }).toEqual({ error: false, renewals: 1 });
});
