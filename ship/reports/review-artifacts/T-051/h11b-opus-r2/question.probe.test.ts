// Review only, T-048 S5a2 to S5a4: the real AppRoot, React's own effects, a WebSocket the test drives.
import * as React from "react";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../../projects/yaarian/apps/mobile/App";
import * as words from "../../projects/yaarian/apps/mobile/src/viewmodel/accountTexts";
import { mount, turn, type Host } from "./mount";
import { FRIEND, FRIENDSHIP, KEY, ME, ORIGINS, deferred, incoming, jsonResponse, ringing, sessionOf, world, type World } from "./world";

jest.mock("react-native-safe-area-context", () => ({ SafeAreaView: "SafeAreaView", SafeAreaProvider: "SafeAreaProvider" }));
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ setItemAsync: jest.fn(), getItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

class Socket {
  static all: Socket[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((m: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  protocol = "yaarian.v1";
  closed = false;
  constructor(readonly url: string, readonly protocols: string[]) { Socket.all.push(this); }
  close() { if (!this.closed) { this.closed = true; this.onclose?.(); } }
}
const said: string[] = [];
const realSocket = globalThis.WebSocket;
const SIGN_OUT = "Sign out on this phone";
const DELETE = "DELETE /v1/session";
const RENEW = "POST /v1/session/renew";

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;
  (globalThis as any).WebSocket = Socket;
  Socket.all = [];
  said.length = 0;
  jest.replaceProperty(Platform, "OS", "ios");
  jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation((text) => void said.push(text));
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
});
afterEach(() => { jest.restoreAllMocks(); (globalThis as any).WebSocket = realSocket; });

async function app(before: (w: World) => void = () => undefined) {
  const w = await world();
  const good = (line: string, body: unknown) => w.answers.set(line, () => jsonResponse(body));
  good("GET /v1/me/profile", { accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] });
  good("GET /v1/catalog", { interests: ["music"], languages: ["en"] });
  good("GET /v1/friendships", { items: [{ id: FRIENDSHIP, friend: FRIEND, friendHandle: "calm_fox", since: "2026-12-01T10:00:00.000Z" }] });
  before(w);
  w.calls(); // with the stand-ins, before the app makes its own
  const screen = mount(React.createElement(AppRoot, { origins: ORIGINS, store: w.store, fetchImpl: w.fetchImpl, environment: "test" }));
  await turn();
  const ring = () => w.scope().bus.publish(ringing(incoming(w.clock)));
  const count = (line: string) => w.lines().filter((item) => item === line).length;
  return { w, screen, ring, count };
}
type App = Awaited<ReturnType<typeof app>>;
const ask = async ({ screen }: App) => { screen.tap("Settings"); await turn(); screen.tap(SIGN_OUT); await turn(); };
const asks = ({ screen }: App) => screen.text().includes(words.SIGN_OUT_TITLE);
const pass = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** The buttons a screen reader can reach: none of their parents is hidden or not drawn. */
function reachable(screen: App["screen"]): string[] {
  const found: string[] = [];
  const walk = (host: Host | string, hidden: boolean): void => {
    if (typeof host === "string") return;
    const styles = [host.props.style].flat(9).filter(Boolean) as { display?: string }[];
    const now = hidden || host.props.accessibilityElementsHidden === true || styles.some(({ display }) => display === "none");
    if (!now && typeof (host.props.onClick ?? host.props.onPress) === "function") found.push(screen.words(host).trim());
    host.children.forEach((child) => walk(child, now));
  };
  walk(screen.hosts()[0]!, false);
  return found;
}

it("a double tap keeps the sign-in; after half a second the second button signs out, with one DELETE", async () => {
  const t = await app();
  await ask(t);
  t.screen.tap(words.SIGN_OUT_FOR_GOOD); await turn();
  expect([asks(t), t.count(DELETE), t.w.storage.data.has(KEY)]).toEqual([true, 0, true]);
  expect(said).toEqual([words.SIGN_OUT_TEXT]);
  expect(reachable(t.screen)).toEqual([words.STAY_SIGNED_IN, words.SIGN_OUT_FOR_GOOD]);
  await pass(520);
  t.screen.tap(words.SIGN_OUT_FOR_GOOD); t.screen.tap(words.SIGN_OUT_FOR_GOOD); await turn(); await turn();
  expect([t.count(DELETE), t.w.storage.data.has(KEY), t.w.auth.getView().state.kind]).toEqual([1, false, "signedOut"]);
  expect(t.screen.errors).toEqual([]);
});

it("asked again after `Stay`: the half second counts anew, and `Stay` leads back to the same place", async () => {
  const t = await app();
  await ask(t);
  await pass(520);
  t.screen.tap(words.STAY_SIGNED_IN); await turn();
  expect([asks(t), t.screen.button(SIGN_OUT) !== undefined]).toEqual([false, true]);
  t.screen.tap(SIGN_OUT); await turn();
  t.screen.tap(words.SIGN_OUT_FOR_GOOD); await turn();
  expect([asks(t), t.count(DELETE)]).toEqual([true, 0]);
});

it("a call that comes while the question is open closes it and can be taken", async () => {
  const t = await app();
  await ask(t);
  t.ring(); await turn();
  expect([asks(t), t.screen.text().includes("is calling you"), t.count(DELETE)]).toEqual([false, true, 0]);
  expect(reachable(t.screen)).toEqual(expect.arrayContaining(["Accept", "Decline"]));
});

it("PROBE a tap on the sign-out button that ends after a call has come: is the call covered?", async () => {
  const t = await app();
  t.screen.tap("Settings"); await turn();
  const under = t.screen.button(SIGN_OUT)!; // the finger is down
  t.ring(); await turn();
  expect(t.screen.text()).toContain("is calling you");
  (under.props.onClick ?? under.props.onPress)({ nativeEvent: {}, stopPropagation() {}, preventDefault() {}, persist() {} });
  await turn();
  expect(asks(t)).toBe(false); // the call must be seen
});

it("PROBE a failed block's box under the question: out of reach?", async () => {
  const t = await app();
  t.w.box()!.keep({ kind: "block", accountId: FRIEND } as never, "calm_fox");
  await ask(t);
  expect(t.screen.text()).toContain("calm_fox");
  expect(reachable(t.screen)).toEqual([words.STAY_SIGNED_IN, words.SIGN_OUT_FOR_GOOD]);
});

it("PROBE the question is said once, also when the app beneath finishes loading", async () => {
  const profile = deferred<Response>();
  const t = await app((w) => void w.answers.set("GET /v1/me/profile", () => profile.promise));
  t.screen.tap(SIGN_OUT); await turn();
  await pass(520);
  profile.resolve(jsonResponse({ accountId: ME, handle: "me_here", interests: ["music"], languages: ["en"] }));
  await turn();
  expect(asks(t)).toBe(true);
  expect(said).toEqual([words.SIGN_OUT_TEXT]);
});

it("a lost profile, an ended sign-in: our 401 closes the question and says why", async () => {
  const t = await app();
  await ask(t);
  t.w.answers.set("GET /v1/friendships", () => jsonResponse({ error: "unauthorized" }, 401));
  await t.w.scope().api.listFriends().catch(() => undefined); await turn();
  expect([asks(t), t.count(DELETE)]).toEqual([false, 0]);
  expect(t.screen.text()).toContain(words.SESSION_ENDED_TEXT);
});

describe("D-351 over the real event socket, with a clock", () => {
  const fake = () => jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
  afterEach(() => jest.useRealTimers());
  const step = async () => { for (let n = 0; n < 8; n += 1) await new Promise((resolve) => setImmediate(resolve)); };
  /** Every connection fails at once, for `minutes`. */
  async function outage(renew: () => Response | Promise<Response>, minutes: number) {
    const w = await world();
    w.calls();
    fake();
    w.server.renew = renew;
    const at = w.sent.length;
    mount(React.createElement(AppRoot, { origins: ORIGINS, store: w.store, fetchImpl: w.fetchImpl, environment: "test" }));
    await step();
    let sockets = 0;
    for (let s = 0; s < minutes * 60; s += 1) {
      for (const socket of Socket.all.filter((item) => !item.closed)) { sockets += 1; socket.close(); }
      await step();
      jest.advanceTimersByTime(1000);
      await step();
    }
    const renewals = w.lines(at).filter((line) => line === RENEW).length;
    return { sockets, renewals, w };
  }
  it("three hours without a server: at most one renewal for three connections", async () => {
    const { sockets, renewals } = await outage(() => jsonResponse({ error: "internal" }, 503), 180);
    console.log(`outage of 180 min: ${sockets} connections, ${renewals} renewals`);
    expect(renewals).toBeLessThanOrEqual(Math.ceil(sockets / 3) + 1);
    expect(renewals).toBeGreaterThan(50);
  });
  it("only the socket is refused: one renewal, then none", async () => {
    const { sockets, renewals } = await outage(() => jsonResponse({ expiresAt: new Date(Date.now() + 365 * 86_400_000).toISOString() }), 60);
    console.log(`socket refused for 60 min: ${sockets} connections, ${renewals} renewals`);
    expect(renewals).toBeLessThanOrEqual(2);
  });
  it("a sign-in ended on the server is found within ten seconds or so, and no socket is tried after it", async () => {
    const { sockets, w } = await outage(() => jsonResponse({ error: "unauthorized" }, 401), 5);
    expect(w.auth.getView()).toMatchObject({ state: { kind: "signedOut" }, error: words.SESSION_ENDED_TEXT });
    expect(sockets).toBeLessThanOrEqual(3);
  });
});

it("the session used here is the stored one", () => expect(sessionOf("A").accountId).toBe(ME));
