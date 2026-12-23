/** PR #200 round 3 (Opus): status matrix, late replies, retries through App.tsx. */
import { AppState } from "react-native";

import { AppRoot } from "../App";
import { SIGN_OUT_UNCONFIRMED_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { app, BASE, DAY, HOUR, iso, KEY } from "../test-support/pr200";
import { mountShimmed } from "../test-support/reactShim";
import { REGISTER_FORM } from "../test-support/scopeHarness";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const A = { ...sessionOf("A"), expiresAt: iso(BASE + 5 * DAY) };
const NEW = iso(BASE + 30 * DAY);
const raw = (status: number): Response => ({ status, ok: status >= 200 && status < 300, headers: new Headers(), text: () => new Promise(() => undefined) }) as unknown as Response;
const STATUSES = [200, 201, 202, 204, 206, 301, 304, 400, 401, 403, 404, 409, 429, 500, 502, 503];
const unhandled: unknown[] = [];
beforeAll(() => void process.on("unhandledRejection", (e) => unhandled.push(e)));
afterAll(() => expect(unhandled).toEqual([]));

it.each(STATUSES)("DELETE %i on time, body never ends: line only when not 204 or 401, no wait", async (status) => {
  const h = app({ seed: A, reply: async (r) => (r.method === "DELETE" ? raw(status) : jsonResponse({ expiresAt: NEW }, 200)) });
  await h.auth.load();
  await flush();
  await h.auth.signOut();
  expect(h.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: status === 204 || status === 401 ? null : SIGN_OUT_UNCONFIRMED_TEXT });
  expect(h.storage.data.has(KEY)).toBe(false);
});

it.each([...STATUSES, 0])("DELETE %i after the limit: the line stays, the next account is untouched", async (status) => {
  const late = deferred<Response>();
  const h = app({ seed: A, reply: async (r) => (r.method === "DELETE" ? late.promise : jsonResponse({ expiresAt: NEW }, 200)) });
  await h.auth.load();
  await flush();
  const out = h.auth.signOut();
  await flush();
  h.clock.advance(4_999);
  await flush();
  expect(h.auth.getView().state.kind).toBe("signingOut");
  h.clock.advance(1);
  await out;
  expect(h.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: SIGN_OUT_UNCONFIRMED_TEXT });
  await h.auth.register(REGISTER_FORM);
  await h.auth.settled();
  const before = h.auth.getView();
  if (status === 0) late.reject(new TypeError("offline"));
  else late.resolve(raw(status));
  await flush();
  expect(h.auth.getView()).toBe(before);
  expect(h.auth.token()).toBe(sessionOf("B").sessionToken);
});

it.each(STATUSES.filter((s) => s !== 200 && s !== 401))("renewal %i changes nothing and keeps the session", async (status) => {
  const body = status === 204 || status === 304 ? raw(status) : status === 301 ? raw(status) : jsonResponse({ expiresAt: NEW }, status);
  const h = app({ seed: A, reply: async () => body });
  await h.auth.load();
  await flush();
  expect(h.auth.getView()).toMatchObject({ state: { kind: "signedIn", session: A }, error: null, notice: null });
  expect(JSON.parse(h.storage.data.get(KEY)!)).toEqual(A);
});

it("renewal 401 after the limit: for the current session it still ends it, for an earlier one nothing", async () => {
  const late = deferred<Response>();
  const h = app({ seed: A, reply: async (r) => (r.method === "DELETE" ? new Response(null, { status: 204 }) : late.promise) });
  await h.auth.load();
  await flush();
  h.clock.advance(10_000);
  await flush();
  late.resolve(jsonResponse({ error: "unauthorized" }, 401));
  await flush();
  await h.auth.settled();
  expect(h.auth.getView().state.kind).toBe("signedOut");
});

it("a stored expiry that the server moved while the reply was too late is only a hint: an hour later it is renewed", async () => {
  let n = 0;
  const late = deferred<Response>();
  const h = app({ seed: A, reply: async () => (++n === 1 ? late.promise : jsonResponse({ expiresAt: NEW }, 200)) });
  await h.auth.load();
  await flush();
  h.clock.advance(10_000);
  await flush();
  late.resolve(jsonResponse({ expiresAt: NEW }, 200));
  await flush();
  h.clock.advance(HOUR);
  h.auth.onForeground();
  await flush();
  await h.auth.settled();
  expect(JSON.parse(h.storage.data.get(KEY)!)).toEqual({ ...A, expiresAt: NEW });
});

type El = { type: unknown; props: { label?: string; onPress?: () => void; children?: unknown; session?: unknown; onSubmit?: unknown } };
function buttons(node: unknown, found: Record<string, () => void> = {}): Record<string, () => void> {
  if (Array.isArray(node)) node.forEach((n) => buttons(n, found));
  else if (node !== null && typeof node === "object") {
    const { props } = node as El;
    if (props?.label !== undefined && props.onPress !== undefined) found[props.label] = props.onPress;
    if (props?.children !== undefined) buttons(props.children, found);
  }
  return found;
}
async function brokenApp(failures: number) {
  jest.spyOn(AppState, "addEventListener").mockReturnValue({ remove: () => undefined } as ReturnType<typeof AppState.addEventListener>);
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(A) });
  const get = storage.getItem;
  let left = failures;
  storage.getItem = async (key) => {
    if (key === KEY && left > 0) {
      left -= 1;
      throw new Error("keystore");
    }
    return get(key);
  };
  const sent: string[] = [];
  const fetchImpl = (async (_u: string, init: RequestInit) => {
    sent.push(init.method!);
    return new Response(null, { status: 503 });
  }) as unknown as typeof fetch;
  const props = { origins: { http: "https://api.example.test", ws: "wss://api.example.test" }, store: new SessionStore(storage, () => INSTALL_ID), fetchImpl };
  const root = mountShimmed(AppRoot as unknown as (props: object) => El, props);
  root.render();
  await flush();
  return { root, storage, sent };
}

it("App: Try again fails, fails twice when tapped twice, then works: the session is shown", async () => {
  const { root, sent } = await brokenApp(3);
  for (let i = 0; i < 2; i += 1) {
    const { "Try again": again } = buttons(root.render());
    again!();
    again!(); // before the redraw
    await flush();
  }
  buttons(root.render())["Try again"]!();
  await flush();
  expect(root.render().props.session).toEqual(A);
  expect(sent).toEqual(["POST"]);
});

it("App: Try again, then Sign in again before the redraw: erased and signed out, never shown", async () => {
  const { root, storage, sent } = await brokenApp(1);
  const b = buttons(root.render());
  b["Try again"]!();
  b["Sign in again"]!();
  await flush();
  expect(root.render().props.onSubmit).toBeDefined();
  expect(storage.data.has(KEY)).toBe(false);
  expect(sent).toEqual([]);
});
