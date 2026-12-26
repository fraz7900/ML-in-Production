/** T-052 A7c: the small points of the reviews (F-T-048-466, 471, 476 to 478, and a touch that was dragged away). */
import { ApiClient } from "../src/api/client";
import { ConfirmScreen } from "../src/screens/ConfirmScreen";
import { DeleteScreen } from "../src/screens/DeleteScreen";
import { AuthController, SIGN_OUT_UNCONFIRMED_TEXT } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { openScope } from "../src/sync/sessionScope";
import { CallOverlay } from "../src/ui/CallOverlay";
import { Button } from "../src/ui/kit";
import { useTapGuard } from "../src/ui/tapGuard";
import { FRIEND, INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { memoryStorage, sessionOf, tokenFor } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const KEY = "yaarian.session";
const MARK = "yaarian.cleanup";
const quiet = () => new Promise<never>(() => undefined);
const yearFromNow = () => ({ expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString() });

/** A controller over a store, with the timers it sets. */
function controller(seed: Record<string, string>, api: object, register: (...given: unknown[]) => Promise<unknown> = quiet) {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, ...seed });
  const timers: { run: () => void; ms: number }[] = [];
  const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), register as never, undefined, undefined, {
    api: { renewSession: quiet, accountStatus: quiet, deleteSession: quiet, ...api } as never,
    schedule: (run, ms) => {
      timers.push({ run, ms });
      return () => undefined;
    },
  });
  return { auth, storage, timers };
}

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("477: a registration that was given up can replace nothing", () => {
  it("is broken off, and a sign-in that comes all the same is ended", async () => {
    let answer!: (value: unknown) => void;
    let signal: AbortSignal | undefined;
    const deleteSession = jest.fn(async () => undefined);
    const t = controller({}, { deleteSession }, (_request, _close, _code, given) => {
      signal = given as AbortSignal;
      return new Promise((done) => (answer = done));
    });
    await t.auth.load();
    const tried = t.auth.register({ handle: "chai_lover", declaredAdult: true, acceptedTerms: true });
    await flush();
    t.timers.filter((timer) => timer.ms === 10_000).at(-1)!.run();
    await tried;
    expect(signal?.aborted).toBe(true);
    answer(sessionOf("B"));
    await flush();
    expect(deleteSession).toHaveBeenCalledWith(tokenFor("B"), expect.anything());
    expect(t.auth.getView().state.kind).toBe("signedOut");
  });

  it("the request itself carries the signal", async () => {
    const fetchImpl = jest.fn<Promise<Response>, [string, RequestInit]>(async () => jsonResponse({ error: "internal" }, 500));
    const abort = new AbortController();
    const api = new ApiClient({ baseUrl: "https://api.example.test", getToken: () => null, fetchImpl: fetchImpl as never });
    await api.register({ installId: INSTALL_ID, clientVersion: "1.0.0", handle:"chai_lover", declaredAdult: true, acceptedTermsVersion: "2026-01-01" }, undefined, undefined, abort.signal).catch(() => undefined);
    expect(fetchImpl.mock.calls[0]?.[1].signal).toBe(abort.signal);
  });
});

it("471: a status question that is lost is asked again at the next return, and by the socket's next failures", async () => {
  const accountStatus = jest.fn<Promise<unknown>, []>().mockRejectedValueOnce(new Error("lost")).mockResolvedValue({ status: "active" });
  const t = controller({ [KEY]: JSON.stringify(sessionOf("A")) }, { renewSession: async () => yearFromNow(), accountStatus });
  await t.auth.load();
  await flush();
  await expect(t.auth.renewNow(tokenFor("A"))).resolves.toBe(false); // the socket's counter starts again
  t.auth.onForeground();
  await flush();
  expect(accountStatus).toHaveBeenCalledTimes(2);
  t.auth.onForeground();
  await flush();
  expect(accountStatus).toHaveBeenCalledTimes(2); // answered: no more
});

describe("476: nothing is erased without a word", () => {
  it.each([
    ["a damaged sign-in beside a mark that names another", "{cut", { sessionKey: true, ownerTokens: [tokenFor("B")], quietAccountId: null }],
    ["a good sign-in beside a later build's mark", JSON.stringify(sessionOf("A")), { sessionKey: true, owners2: [tokenFor("B")], quietAccountId: null }],
  ])("%s", async (_, stored, mark) => {
    const storage = memoryStorage({ [KEY]: stored, [MARK]: JSON.stringify(mark) });
    await expect(new SessionStore(storage, () => INSTALL_ID).load()).rejects.toThrow();
    expect(storage.data.get(KEY)).toBe(stored);
  });
});

it("466: while a sign-out drains, nothing new is read, and what has to leave still leaves", async () => {
  const fetchImpl = jest.fn(async () => jsonResponse({ error: "internal" }, 500));
  const scope = openScope({
    rootApi: new ApiClient({ baseUrl: "https://api.example.test", getToken: () => null, fetchImpl: fetchImpl as never }),
    session: sessionOf("A"),
    onRejected: () => undefined,
    schedule: () => () => undefined,
  });
  scope.owned("held", () => ({ finish: quiet, close: () => undefined }));
  void scope.drain();
  await expect(scope.api.listFriends()).rejects.toMatchObject({ code: "network" });
  expect(fetchImpl).not.toHaveBeenCalled();
  await scope.api.block({ accountId: FRIEND as never }).catch(() => undefined); // a hang-up, a block, a report
  expect(fetchImpl).toHaveBeenCalledTimes(1);
});

it("478: the sentence about the profile holds also for one who has none that others see", () => {
  expect(SIGN_OUT_UNCONFIRMED_TEXT).toContain("If others could see your profile");
});

describe("a touch that was dragged away leaves nothing behind", () => {
  it.each([
    ["it was dragged off and let go", true],
    ["it was let go on the button, where the release comes before the tap", false],
  ])("%s", (_, dragged) => {
    jest.useFakeTimers();
    let ms = 1_000;
    const since = { current: 1_000 };
    const guard = mountShimmed(() => useTapGuard(() => ms, since, 500), {}).render();
    guard.pressIn(); // inside the guard
    ms += 1_000;
    guard.pressOut();
    if (dragged) jest.advanceTimersByTime(1);
    expect(guard()).toBe(dragged); // a later activation by a screen reader; or the tap of this very touch
  });

  it("every guarded button says when its touch ends", () => {
    const ready = Object.assign(() => true, { pressIn: jest.fn(), pressOut: jest.fn() });
    const model = { actions: [{ key: "decline", label: "Decline", kind: "danger" }] };
    const trees: [unknown, string][] = [
      [CallOverlay({ model: model as never, onAction: () => undefined, safety: null, ready }), "Decline"],
      [mountShimmed(ConfirmScreen, { title: "t", text: "x", keepLabel: "No", onKeep: jest.fn(), goLabel: "Yes", onGo: jest.fn() }).render(), "Yes"],
      [mountShimmed(DeleteScreen, { calls: null, deletion: null, onKeep: jest.fn(), onDelete: jest.fn() }).render(), "Delete for good"],
    ];
    const find = (node: unknown, label: string): { onPressOut?: () => void } | undefined => {
      if (Array.isArray(node)) return node.map((child) => find(child, label)).find(Boolean);
      const element = node as { type?: unknown; props?: { label?: string; children?: unknown } } | null;
      if (element === null || typeof element !== "object") return undefined;
      return element.type === Button && element.props?.label === label ? (element.props as object) : find(element.props?.children, label);
    };
    for (const [tree, label] of trees) expect(find(tree, label)?.onPressOut).toEqual(expect.any(Function));
  });
});
