/** PR #200 round 2 (Opus): App.tsx must hand both abort signals to the client; test-support/pr200.ts only copies that wiring. */
import { AppState } from "react-native";

import { AppRoot } from "../App";
import { SIGN_OUT_UNCONFIRMED_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { askSignOut } from "../test-support/signOut";
import { memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

type Element = { props: { onSignOut?: () => void; error?: string | null } };

it("AppRoot: a hung renewal is aborted at 10 s and a hung DELETE at 5 s, and sign-out then ends with the line", async () => {
  jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  const spy = jest.spyOn(AppState, "addEventListener").mockReturnValue({ remove: () => undefined } as ReturnType<typeof AppState.addEventListener>);
  try {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, "yaarian.session": JSON.stringify(sessionOf("A")) });
    const aborted: string[] = [];
    const fetchImpl = ((_url: string, init: RequestInit) =>
      new Promise((_resolve, reject) =>
        init.signal?.addEventListener("abort", () => {
          aborted.push(init.method!);
          reject(new Error("aborted"));
        }),
      )) as unknown as typeof fetch;
    const props = { origins: { http: "https://api.example.test", ws: "wss://api.example.test" }, store: new SessionStore(storage, () => INSTALL_ID), fetchImpl };
    const root = mountShimmed(AppRoot as unknown as (props: object) => Element, props);
    root.render();
    await flush();
    jest.advanceTimersByTime(10_000);
    await flush();
    expect(aborted).toEqual(["POST"]);
    askSignOut(() => root.render().props)();
    await flush();
    jest.advanceTimersByTime(5_000);
    await flush();
    expect(aborted).toEqual(["POST", "DELETE"]);
    expect(root.render().props.error).toBe(SIGN_OUT_UNCONFIRMED_TEXT);
  } finally {
    spy.mockRestore();
    jest.useRealTimers();
  }
});
