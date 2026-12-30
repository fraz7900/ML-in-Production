/**
 * T-048 A7d: one rule for the check while the events connection is refused (F-T-048-491 to 493), a closed door after a
 * sign-in is given up (486, 487), words only with their status (F-T-051-359), and silence under a question (360).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { CallIneligibleReason } from "@yaarian/shared";
import { AccessibilityInfo, AppState, Platform } from "react-native";

import { AppRoot } from "../App";
import { ApiError, STATUS_OF, wordOf, type ApiErrorCode } from "../src/api/errors";
import { connectEvents, type SocketFactory } from "../src/events/eventSocket";
import { ConfirmScreen } from "../src/screens/ConfirmScreen";
import { RegisterScreen } from "../src/screens/RegisterScreen";
import { appOwnerFor } from "../src/session/appOwner";
import { AuthController } from "../src/session/authController";
import { SessionStore } from "../src/session/sessionStore";
import { UPDATE_TEXT } from "../src/viewmodel/updateTexts";
import { INSTALL_ID, TOKEN, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { mountShimmed } from "../test-support/reactShim";
import { deferred, memoryStorage, sessionOf, tokenFor } from "../test-support/storageFakes";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const KEY = "yaarian.session";
const MINUTE = 60_000;
const SUSPENDED = { status: "suspended" as const, until: null, reason: "rules" as const };
const ACTIVE = { status: "active" as const };

afterEach(() => jest.restoreAllMocks());

describe("the one rule while the events connection is refused", () => {
  async function signedIn(chance = () => 0) {
    const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
    const clock = { elapsed: 0, date: Date.now() };
    const timers: { ms: number; run: () => void; cancelled: boolean }[] = [];
    const status = jest.fn<Promise<unknown>, []>(async () => ACTIVE);
    const renew = jest.fn(async () => ({ expiresAt: new Date(clock.date + 365 * 24 * 60 * MINUTE).toISOString() }));
    const auth = new AuthController(new SessionStore(storage, () => INSTALL_ID), async () => Promise.reject(new Error("no")), () => new Date(clock.date), undefined, {
      api: { renewSession: renew, accountStatus: status, deleteSession: async () => undefined } as never,
      schedule: (run, ms) => {
        const timer = { ms, run, cancelled: false };
        timers.push(timer);
        return () => void (timer.cancelled = true);
      },
      monotonicNow: () => clock.elapsed,
      chance,
    });
    await auth.load();
    await flush();
    const token = tokenFor("A");
    const waiting = () => timers.filter((timer) => timer.ms >= MINUTE && !timer.cancelled);
    const next = async () => {
      waiting().at(-1)!.run();
      await flush();
    };
    const refused = async () => {
      auth.connectionRefused(token);
      await flush();
    };
    const front = async (elapsed: number, date = elapsed) => {
      clock.elapsed += elapsed;
      clock.date += date;
      auth.onForeground();
      await flush();
    };
    const first = async () => {
      timers.find((timer) => timer.ms === Math.floor(chance() * 10_000))!.run();
      await flush();
    };
    return { auth, token, status, renew, storage, waiting, next, refused, front, first };
  }

  it("asks at once, then again and again, 5 to 7 minutes apart, with one question out at most", async () => {
    for (const [chance, ms] of [[0, 5 * MINUTE], [0.999, 5 * MINUTE + Math.floor(0.999 * 2 * MINUTE)]] as const) {
      const t = await signedIn(() => chance);
      await t.refused();
      await t.refused(); // a second streak of the same watch asks nothing more
      if (chance > 0) await t.first(); // A7f: the first question waits a random part
      expect(t.status).toHaveBeenCalledTimes(1);
      expect(t.waiting().map((timer) => timer.ms)).toEqual([ms]);
      await t.next();
      await t.next();
      expect(t.status).toHaveBeenCalledTimes(3);
      expect(t.renew).toHaveBeenCalledTimes(1); // the start's own: the question needs none
    }
  });

  it("a lost or refused question counts as asked and nothing more; the next turn asks again", async () => {
    const t = await signedIn();
    t.status.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new ApiError("internal", 503)).mockResolvedValue(SUSPENDED);
    await t.refused();
    expect(t.waiting().map((timer) => timer.ms)).toEqual([MINUTE]); // A7i: retried once after 60 s
    await t.next();
    expect([t.status.mock.calls.length, t.auth.getView().barred]).toEqual([2, null]);
    expect(t.waiting().map((timer) => timer.ms)).toEqual([5 * MINUTE]); // A7i: then 5 to 7 min
    await t.next();
    expect(t.auth.getView().barred).not.toBeNull(); // 493: also after earlier answers
    expect(t.waiting()).toEqual([]);
  });

  it("our 401 ends the sign-in and the watch", async () => {
    const t = await signedIn();
    t.status.mockRejectedValue(new ApiError("unauthorized", 401));
    await t.refused();
    await t.auth.settled();
    expect([t.auth.getView().state.kind, t.storage.data.has(KEY), t.waiting()]).toEqual(["signedOut", false, []]);
  });

  it("a question that hangs is not doubled", async () => {
    const t = await signedIn();
    t.status.mockReturnValue(new Promise(() => undefined));
    await t.refused();
    await t.next();
    await t.front(2 * MINUTE);
    expect(t.status).toHaveBeenCalledTimes(1);
  });

  it.each<[string, number, number, number]>([
    ["just under a minute", MINUTE, MINUTE, 1],
    ["over a minute", MINUTE + 1, MINUTE + 1, 2],
    ["a sleep that the elapsed clock missed", 0, 60 * MINUTE, 2],
    ["a date set back", 2 * MINUTE, -60 * MINUTE, 2],
  ])("a return to the app, %s", async (_name, elapsed, date, asked) => {
    const t = await signedIn();
    await t.refused();
    await t.front(elapsed, date);
    expect(t.status).toHaveBeenCalledTimes(asked);
  });

  it("492: the connection ends it, and an answer asked for before it bars nothing", async () => {
    const t = await signedIn();
    const late = deferred<unknown>();
    t.status.mockReturnValueOnce(late.promise);
    await t.refused();
    t.auth.connectionAccepted();
    t.auth.connectionOpened();
    late.resolve(SUSPENDED);
    await flush();
    expect([t.auth.getView().barred, t.waiting()]).toEqual([null, []]);
    await t.front(10 * MINUTE);
    expect(t.status).toHaveBeenCalledTimes(1);
  });

  it("a sign-out ends it, and an earlier account's socket starts none", async () => {
    const t = await signedIn();
    t.auth.connectionRefused(tokenFor("B"));
    expect(t.status).not.toHaveBeenCalled();
    await t.refused();
    await t.auth.signOut();
    expect(t.waiting()).toEqual([]);
  });
});

it("486: a socket that was stopped says nothing more", () => {
  const made = { protocol: "yaarian.v1", onopen: () => undefined, onmessage: jest.fn<void, [{ data: unknown }]>(), onclose: null, onerror: null, close: () => undefined };
  const onEvent = jest.fn();
  const onStatus = jest.fn();
  const stop = connectEvents({ url: "wss://x.test/v1/events", token: TOKEN, onEvent, onStatus, createSocket: (() => made) as unknown as SocketFactory });
  const frame = { data: JSON.stringify({ v: 1, eventId: `evt_${"x".repeat(22)}`, type: "block.applied", accountId: sessionOf("B").accountId }) };
  made.onmessage(frame);
  expect(onEvent).toHaveBeenCalledTimes(1);
  stop();
  onStatus.mockClear();
  made.onmessage(frame);
  made.onopen();
  expect([onEvent.mock.calls.length, onStatus.mock.calls]).toEqual([1, []]);
});

it("487: a 401 held during a deletion leaves no signed-in app, and so no client without its guard", async () => {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const remove = deferred<Response>();
  const fetchImpl = (async (url: string, init: RequestInit) => {
    if (url.endsWith("/v1/account") && init.method === "DELETE") return remove.promise;
    if (url.endsWith("/v1/session/renew")) return jsonResponse({ expiresAt: new Date(Date.now() + 365 * 24 * 60 * MINUTE).toISOString() });
    return jsonResponse({ items: [] });
  }) as unknown as typeof fetch;
  const origins = { http: "https://api.example.test", ws: "wss://api.example.test" };
  const owner = appOwnerFor(store, { origins, fetchImpl });
  const root = mountShimmed(AppRoot as unknown as (props: object) => unknown, { origins, store, fetchImpl });
  root.render();
  owner.screenShown();
  await flush();
  const signedInApp = () => JSON.stringify(root.render(), (key, value) => (key === "_owner" ? undefined : typeof value === "function" ? value.name : value)).includes('"wsOrigin"');
  expect(signedInApp()).toBe(true);
  const heard = jest.fn();
  owner.auth.subscribe(heard);
  void owner.auth.deleteAccount();
  heard.mockClear();
  owner.scopes.current()!.close(); // as its own client does on our 401
  await owner.auth.sessionRejected(tokenFor("A"));
  expect(heard).toHaveBeenCalled(); // drawn again at once, not at the deletion's answer
  expect(signedInApp()).toBe(false);
});

describe("F-T-051-359: a word counts only with a status that the server sends it with", () => {
  const server = join(__dirname, "../../../services/backend/src");
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) return files(path);
      return name.endsWith(".ts") && !name.includes(".test.") && !name.startsWith("test-") ? [path] : [];
    });
  // Without the file routes: no request of the app goes to one yet, as with the health route's own word below.
  const source = files(server).filter((path) => !path.startsWith(join(server, "files/")))
    .map((path) => readFileSync(path, "utf8")).join("\n");

  /** Every pair that stands in the source as it is. */
  const written = [
    ...source.matchAll(/(?:HttpError|refused)\((\d{3}), "([a-z_]+)"/g),
    ...source.matchAll(/code\((\d{3})\)\.send\(\{ error: "([a-z_]+)"/g),
  ]
    .map(([, status, word]) => [word!, Number(status)] as const)
    .filter(([word]) => word !== "not_ready"); // the health route's own: no request of the app reads it

  /** The places that pick the word while they run, with every pair that each can give. */
  const eligibility = CallIneligibleReason.options.map((word) => [word, 409] as const);
  const talk = [
    ["unauthorized", 401], ["invalid_request", 400], ["conflict", 409], ["not_available", 409], ["email_not_confirmed", 409],
    ["practice_off", 409], ["day_limit", 429], ["person_limit", 429],
  ] as const;
  const fallback = [["bad_request", 400], ["bad_request", 413], ["bad_request", 415], ["internal", 500]] as const;
  const sent: (readonly [string, number])[] = [...written, ...eligibility, ...talk, ...fallback];

  it("the server's source has no other place that picks a word while it runs", () => {
    const sites = [...source.matchAll(/new HttpError\((?!\d{3}, ")[^;\n]*/g)].map(([line]) => line);
    // This passes on an error made elsewhere, so it picks no word.
    const forwarding = "new HttpError(error.status, error.code, false, error.logCode)";
    expect(sites.filter((site) => site === forwarding)).toHaveLength(1);
    expect(sites.filter((site) => site !== forwarding)).toHaveLength(7);
    expect(written.length).toBeGreaterThan(150);
  });

  it("the table is exactly what the server sends", () => {
    const pairs = (list: readonly (readonly [string, number])[]) => [...new Set(list.map(([word, status]) => `${word} ${status}`))].sort();
    const table = Object.entries(STATUS_OF).flatMap(([word, statuses]) => statuses.map((status) => [word, status] as const));
    expect(pairs(table)).toEqual(pairs(sent));
  });

  // Red? Take the exception for `files` away above, and give STATUS_OF the file routes' words with their statuses.
  it("the app's source names no file route", () => {
    const app = join(__dirname, "../src");
    const own = (readdirSync(app, { recursive: true }) as string[]).filter((name) => /\.tsx?$/.test(name) && !name.includes(".test."));
    expect(own.length).toBeGreaterThan(100);
    expect(own.filter((name) => readFileSync(join(app, name), "utf8").includes("/v1/files"))).toEqual([]);
  });

  it("every sent pair keeps its word, and no other pair gives one", () => {
    const statuses = [400, 401, 403, 404, 409, 410, 413, 415, 429, 500, 502, 503];
    for (const word of Object.keys(STATUS_OF) as ApiErrorCode[]) {
      for (const status of statuses) {
        const counts = sent.some(([one, at]) => one === word && at === status);
        expect([word, status, wordOf(new ApiError(word, status))]).toEqual([word, status, counts ? word : "internal"]);
      }
    }
    expect(wordOf(new ApiError("network", 0))).toBe("network");
    expect(wordOf(new ApiError("invalid_response", 200))).toBe("invalid_response");
  });
});

it("385: the registration screen promises no calls yet", () => {
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
  const tree = mountShimmed(RegisterScreen, { busy: false, error: null, onSubmit: async () => null }).render();
  expect(JSON.stringify(tree, (key, value) => (key === "_owner" ? undefined : value))).toContain("Make friends and chat now; voice calls are coming soon.");
});

it("360: under the question about the old account the form says nothing; seen again, it says what is still true", async () => {
  jest.replaceProperty(Platform, "OS", "ios");
  const said = jest.spyOn(AccessibilityInfo, "announceForAccessibilityWithOptions").mockImplementation(() => undefined);
  jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => undefined })) as never);
  said.mockClear();
  const props = { busy: false, error: null, tooOld: false, onSubmit: async () => "v".repeat(43) };
  const mounted = mountShimmed(RegisterScreen, props, { followDeps: true });
  const find = (node: unknown, label: string): (() => void) | undefined => {
    if (Array.isArray(node)) return node.map((child) => find(child, label)).find(Boolean);
    const element = node as { props?: { label?: string; onPress?: () => void; children?: unknown } } | null;
    if (element === null || typeof element !== "object") return undefined;
    return element.props?.label === label ? element.props.onPress : find(element.props?.children, label);
  };
  find(mounted.render(), "Continue")!();
  await flush();
  type Question = { type: unknown; props: { onKeep: () => void } };
  expect((mounted.render() as Question).type).toBe(ConfirmScreen);
  said.mockClear();
  props.tooOld = true; // a late reply of an earlier try
  const question = mounted.render() as Question;
  expect(said).not.toHaveBeenCalled();
  question.props.onKeep();
  mounted.render();
  expect(said.mock.calls.map(([text]) => String(text)).some((text) => text.includes(UPDATE_TEXT))).toBe(true);
});
