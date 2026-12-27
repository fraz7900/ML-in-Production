/**
 * T-048 A6a, F-T-053-351: after a suspension, our 401, a sign-out or a deletion, nothing of the closed session asks the
 * server again, whatever answer or socket frame still comes. The app's own wiring; only fetch and storage are fake.
 */
import { AppState } from "react-native";

import { RequestsScreen } from "../src/screens/RequestsScreen";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { SignedInApp } from "../src/SignedInApp";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { FRIEND, INSTALL_ID, ME, jsonResponse, makeRequest } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { renewAnyway } from "../test-support/renew";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));
const socket: { onEvent: (event: unknown) => void } = { onEvent: () => undefined };
jest.mock("../src/events/eventSocket", () => ({
  connectEvents: (options: { onEvent: (event: unknown) => void }) => ((socket.onEvent = options.onEvent), () => undefined),
}));

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const KEY = "yaarian.session";
type Element = { type: unknown; props: Record<string, unknown> };

beforeEach(() => {
  jest.spyOn(AppState, "addEventListener").mockImplementation(() => ({ remove: () => undefined }) as never);
});
afterEach(() => jest.restoreAllMocks());

async function phone() {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const server = { barred: false, dead: false, status: "suspended" as "suspended" | "active", reportDown: false, actions: deferred<Response>() };
  const sent: string[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice(ORIGINS.http.length);
    sent.push(`${init.method} ${path}`);
    if (server.dead) return jsonResponse({ error: "unauthorized" }, 401);
    if (path === "/v1/account/status") {
      return jsonResponse(server.status === "active" ? { status: "active" } : { status: "suspended", until: null, reason: "spam" });
    }
    if (path === "/v1/session/renew") return jsonResponse({ expiresAt: "2099-01-01T00:00:00.000Z" });
    if (path === "/v1/session") return new Response(null, { status: 204 });
    if (path === "/v1/account") return jsonResponse({ eraseBy: "2027-01-24T00:00:00.000Z" });
    if (server.barred) return jsonResponse({ error: "suspended" }, 403);
    if (path.endsWith("/actions")) return server.actions.promise;
    if (path === "/v1/reports") return new Response(null, { status: server.reportDown ? 503 : 204 });
    return jsonResponse({ items: path === "/v1/friend-requests" ? [makeRequest()] : [] });
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  owner.screenShown();
  await flush();
  const { auth, scopes } = owner;
  const scope = scopes.current()!;
  /** Any request of the session meets the refusal. */
  const suspend = async () => {
    server.barred = true;
    await scope.api.listFriends().catch(() => undefined);
    await flush();
    expect(auth.getView().barred).not.toBeNull();
  };
  const lift = async () => {
    server.barred = false;
    server.status = "active";
    await auth.checkAccount();
    expect(auth.getView().barred).toBeNull();
  };
  return { ...owner, scope, server, sent, suspend, lift };
}
type Phone = Awaited<ReturnType<typeof phone>>;

const elements = (node: unknown): Element[] => {
  if (Array.isArray(node)) return node.flatMap(elements);
  if (node === null || typeof node !== "object") return [];
  const element = node as Element;
  return [element, ...elements(element.props?.["children"])];
};

const report = { targetAccountId: FRIEND as never, context: "profile" as const, category: "harassment" as const, text: "x" };

it.each(["while it lasts", "after it was lifted"])("an Accept that is answered %s starts no new read", async (when) => {
  const t = await phone();
  const api = t.scope.api;
  const reload = jest.fn(() => void api.listFriends().catch(() => undefined));
  const screen = mountShimmed(RequestsScreen as unknown as (p: object) => unknown, {
    api,
    me: ME,
    bus: t.scope.bus,
    onFriendsChanged: reload,
    scope: t.scope,
  });
  screen.render();
  await flush();
  const accept = elements(screen.render()).find((element) => element.props["label"] === "Accept")!;
  (accept.props["onPress"] as () => void)();
  await flush();
  await t.suspend();
  if (when === "after it was lifted") await t.lift();
  const at = t.sent.length;
  t.server.actions.resolve(jsonResponse({ ...makeRequest(), status: "accepted" }));
  await flush();
  expect(reload).toHaveBeenCalledTimes(1);
  expect(t.sent.slice(at)).toEqual([]);
});

it("a `block.applied` that the closed socket still delivers starts no read", async () => {
  const t = await phone();
  const session = sessionOf("A");
  const app = mountShimmed(SignedInApp as unknown as (p: object) => unknown, {
    api: t.api,
    session,
    wsOrigin: ORIGINS.ws,
    onSignOut: () => undefined,
    onDelete: () => undefined,
    scope: t.scope,
  });
  app.render();
  await flush();
  await t.suspend();
  const at = t.sent.length;
  socket.onEvent({ v: 1, eventId: `evt_${"x".repeat(22)}`, type: "block.applied", accountId: FRIEND });
  await flush();
  expect(t.sent.slice(at)).toEqual([]);
});

it.each<[string, (t: Phone) => Promise<unknown>]>([
  ["a suspension", (t) => t.suspend()],
  [
    "our 401",
    async (t) => {
      t.server.dead = true;
      await t.scope.api.listFriends().catch(() => undefined);
    },
  ],
  ["a sign-out", (t) => t.auth.signOut()],
  ["a deletion", (t) => t.auth.deleteAccount()],
])("after %s the client that the session's screens held sends nothing", async (_name, end) => {
  const t = await phone();
  const held = t.scope.api;
  await end(t);
  await t.auth.settled();
  await flush();
  const at = t.sent.length;
  await expect(held.listFriends()).rejects.toMatchObject({ code: "network" });
  await expect(held.report(report)).rejects.toMatchObject({ code: "network" });
  expect(t.sent.slice(at)).toEqual([]);
});

it("after a lifted suspension the old client stays silent, and the session's present one asks", async () => {
  const t = await phone();
  const held = t.scope.api;
  await t.suspend();
  await t.lift();
  const at = t.sent.length;
  await expect(held.listFriends()).rejects.toMatchObject({ code: "network" });
  await t.scope.api.listFriends();
  expect(t.sent.slice(at)).toEqual(["GET /v1/friendships"]);
});

it("the box that outlives a suspension sends again when it is over, and not while it lasts", async () => {
  const t = await phone();
  const box = safetyOutboxFor(t.scope)!;
  box.keep({ kind: "report", report }, "sam");
  await t.suspend();
  let at = t.sent.length;
  await box.retry(FRIEND as never);
  expect(t.sent.slice(at)).toEqual([]);
  await t.lift();
  at = t.sent.length;
  await box.retry(FRIEND as never);
  expect(t.sent.slice(at)).toEqual(["POST /v1/reports"]);
});

it("the box hears a late success of what a screen sent, also after a suspension", async () => {
  const t = await phone();
  safetyOutboxFor(t.scope);
  expect(t.scope.api.lateSuccess.size).toBe(1);
  await t.suspend();
  await t.lift();
  expect(t.scope.api.lateSuccess.size).toBe(1);
});

it("the question how the account stands, the renewal, the deletion and the sign-out still go out while suspended", async () => {
  const t = await phone();
  await t.suspend();
  const at = t.sent.length;
  await t.auth.checkAccount();
  renewAnyway(t.auth, sessionOf("A").sessionToken);
  await flush();
  await t.auth.signOut();
  expect(t.sent.slice(at)).toEqual(expect.arrayContaining(["GET /v1/account/status", "POST /v1/session/renew", "DELETE /v1/session"]));
  const other = await phone();
  await other.suspend();
  await other.auth.deleteAccount();
  expect(other.sent).toContain("DELETE /v1/account");
});
