/**
 * F-T-033-363: an app that stays in the foreground tries again when its event socket opens. This is the Opus reviewer's
 * R2 through the real AppRoot and SignedInApp: without a timer, time alone renews nothing (D-335).
 */
import { AppState } from "react-native";

import { AppRoot } from "../App";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { DAY, HOUR, iso, KEY } from "../test-support/pr200";
import { mountShimmed } from "../test-support/reactShim";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type Element = { type: unknown; props: Record<string, unknown> };
class FakeSocket {
  static opened: FakeSocket[] = [];
  protocol = "yaarian.v1";
  onopen: (() => void) | null = null;
  onmessage: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeSocket.opened.push(this);
  }
  close(): void {}
}

test("R2 the app stays open after a failed start: the socket opening renews the sign-in", async () => {
  const globals = globalThis as unknown as { WebSocket: unknown };
  const realSocket = globals.WebSocket;
  globals.WebSocket = FakeSocket;
  const spy = jest
    .spyOn(AppState, "addEventListener")
    .mockImplementation(() => ({ remove: () => undefined }) as ReturnType<typeof AppState.addEventListener>);
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  try {
    const storage = memoryStorage({
      "yaarian.installId": INSTALL_ID,
      [KEY]: JSON.stringify({ ...sessionOf("A"), expiresAt: iso(Date.now() + DAY) }),
    });
    const fresh = iso(Date.now() + 30 * DAY);
    let online = false;
    let renewals = 0;
    const fetchImpl = (async (url: string) => {
      if (!url.endsWith("/v1/session/renew")) return new Response(null, { status: 503 });
      renewals += 1;
      return online ? jsonResponse({ expiresAt: fresh }, 200) : new Response(null, { status: 503 });
    }) as unknown as typeof fetch;
    const root = mountShimmed(AppRoot as unknown as (props: object) => Element, {
      origins: { http: "https://api.example.test", ws: "wss://api.example.test" },
      store: new SessionStore(storage, () => INSTALL_ID),
      fetchImpl,
    });
    root.render();
    await flush();
    const signedIn = root.render();
    mountShimmed(signedIn.type as (props: object) => Element, signedIn.props).render();
    online = true;
    jest.advanceTimersByTime(HOUR);
    FakeSocket.opened[0]!.onclose!();
    await flush();
    expect(renewals).toBe(1);
    FakeSocket.opened[0]!.onopen!();
    await flush();
    expect(renewals).toBe(2);
    expect((JSON.parse(storage.data.get(KEY)!) as { expiresAt: string }).expiresAt).toBe(fresh);
  } finally {
    jest.useRealTimers();
    spy.mockRestore();
    globals.WebSocket = realSocket;
  }
});
