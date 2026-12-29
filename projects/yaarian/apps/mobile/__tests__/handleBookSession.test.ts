/**
 * T-045 (F-T-034-21): one HandleBook per signed-in session. The screen tests mount the real RequestsScreen over the real
 * ApiClient and ScopeOwner. The server is a fake `fetch`; its 120-a-minute profile limit (PR #176) is simulated here.
 * Time is a test clock behind `Date.now` and `performance.now`: no timers and no sleeps.
 */
import type { AccountId } from "@yaarian/shared";
import * as React from "react";

import { ApiClient } from "../src/api/client";
import { ApiError, type ApiErrorCode } from "../src/api/errors";
import { RequestsScreen } from "../src/screens/RequestsScreen";
import { SignedInApp } from "../src/SignedInApp";
import { ScopeOwner, type SessionScope } from "../src/sync/sessionScope";
import { HandleBook, handleBookFor, UNKNOWN_HANDLE } from "../src/viewmodel/handleBook";
import { FRIEND, makeRequest } from "../test-support/fixtures";
import { mountShimmed } from "../test-support/reactShim";
import { accountFor, deferred, sessionOf, tokenFor } from "../test-support/storageFakes";
import { useLoaderData } from "../test-support/uiHarness";

jest.mock("react", () =>
  (jest.requireActual("../test-support/reactShim") as typeof import("../test-support/reactShim")).shimmedReact(jest.requireActual("react")),
);
jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({}));
jest.mock("../src/hooks/useLoader", () => ({
  useLoader: () => (jest.requireActual("../test-support/uiHarness") as typeof import("../test-support/uiHarness")).currentLoader(),
  messageFor: () => "failed",
}));
jest.mock("../src/events/eventSocket", () => ({ connectEvents: () => () => undefined }));
jest.mock("../src/calls/callScope", () => ({ callRuntimeFor: () => null, startCallHandler: () => undefined }));

const WINDOW_MS = 60_000;
const PROFILE_READS = 120;
const HANDLES: Readonly<Record<string, string>> = { [tokenFor("A")]: "from_a", [tokenFor("B")]: "from_b" };

const clock = { now: 0, elapsed: 0 };
beforeEach(() => {
  Object.assign(clock, { now: 1_000_000, elapsed: 0 });
  jest.spyOn(Date, "now").mockImplementation(() => clock.now);
  jest.spyOn(performance, "now").mockImplementation(() => clock.elapsed);
});
afterEach(() => jest.restoreAllMocks());

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));
const ids = (count: number) => Array.from({ length: count }, (_, i) => `acct_${String(i).padStart(22, "0")}` as AccountId);

const reply = (status: number, body: unknown) =>
  ({ ok: status < 300, status, headers: new Headers(), text: async () => JSON.stringify(body) }) as unknown as Response;

/** Profile reads under a fixed one-minute window. `hold(token)` keeps that account's answers until `release(token)`. */
type NameOf = (token: string, id: string) => string | undefined;

function fakeServer(perWindow = PROFILE_READS, nameOf: NameOf = (token) => HANDLES[token]) {
  const reads: { token: string; id: string }[] = [];
  const held: { token: string; answer: () => void }[] = [];
  const holding = new Set<string>();
  const failing = new Map<string, { status: number; body: unknown }>();
  const window = { start: 0, used: 0 };

  const answer = (token: string, id: string): Response => {
    const failure = failing.get(id);
    if (failure !== undefined) return reply(failure.status, failure.body);
    if (clock.now - window.start >= WINDOW_MS) Object.assign(window, { start: clock.now, used: 0 });
    window.used += 1;
    if (window.used > perWindow) return reply(429, { error: "rate_limited" });
    return reply(200, { accountId: id, handle: nameOf(token, id), interests: [], languages: ["en"] });
  };

  const fetchImpl = ((url: string, init: RequestInit) => {
    const token = (init.headers as Record<string, string>).Authorization!.slice("Bearer ".length);
    const id = url.split("/v1/profiles/")[1];
    if (id === undefined) return Promise.resolve(reply(401, { error: "unauthorized" }));
    reads.push({ token, id });
    if (!holding.has(token)) return Promise.resolve(answer(token, id));
    return new Promise<Response>((resolve) => held.push({ token, answer: () => resolve(answer(token, id)) }));
  }) as unknown as typeof fetch;

  return {
    fetchImpl,
    reads,
    failing,
    held: (token: string) => held.filter((item) => item.token === token).length,
    hold: (token: string) => void holding.add(token),
    release: (token: string) => held.filter((item) => item.token === token).forEach((item) => item.answer()),
    /** Answers the held reads one at a time, newest first, and gives the most that were on their way at once. */
    async answerInTurn() {
      let most = 0;
      await flush();
      while (held.length > 0) {
        most = Math.max(most, held.length);
        held.pop()!.answer();
        await flush();
      }
      return most;
    },
  };
}

/** The server, and sign-in and sign-out the way `AppRoot` owns the session scope. */
function app(perWindow?: number, nameOf?: NameOf) {
  const server = fakeServer(perWindow, nameOf);
  const client = new ApiClient({ baseUrl: "http://127.0.0.1:3000", getToken: () => null, fetchImpl: server.fetchImpl });
  const owner = new ScopeOwner(client, () => undefined);
  const signIn = (letter: "A" | "B"): SessionScope => {
    owner.opened(sessionOf(letter));
    return owner.current()!;
  };
  const signOut = () => owner.ending(sessionOf("A"), "signOut");
  return { server, client, owner, signIn, signOut };
}

function findAll(node: unknown, match: (element: React.ReactElement) => boolean): React.ReactElement[] {
  if (Array.isArray(node)) return node.flatMap((child) => findAll(child, match));
  if (!React.isValidElement(node)) return [];
  const nested = findAll((node.props as { children?: unknown }).children, match);
  return match(node) ? [node, ...nested] : nested;
}

/** The names on the incoming rows ("From <name>"). */
const namesIn = (tree: unknown): string[] =>
  findAll(tree, (element) => String((element.props as { accessibilityLabel?: unknown }).accessibilityLabel).startsWith("From ")).map((element) => String((element.props as { accessibilityLabel?: unknown }).accessibilityLabel).slice("From ".length));

/** Opens the Requests tab: mounts the screen with `from` as its pending incoming requests. */
function openTab(api: ApiClient, scope: SessionScope | undefined, letter: "A" | "B", from: readonly AccountId[]) {
  const me = accountFor(letter) as AccountId;
  const inbox = from.map((id, i) => makeRequest({ id: `freq_${String(i).padStart(22, "0")}` as never, from: id, to: me }));
  const screen = mountShimmed(RequestsScreen, { api, me, bus: scope?.bus ?? ({ subscribe: () => () => undefined } as never), onFriendsChanged: () => undefined, scope });
  const names = () => {
    useLoaderData(inbox);
    return namesIn(screen.render());
  };
  names();
  return { names };
}

const unknown = (names: readonly string[]) => names.filter((name) => name === UNKNOWN_HANDLE).length;

describe("the Requests tab under the profile read limit", () => {
  it("resolves all 150 pending ids once the tab is opened again a minute later", async () => {
    const t = app();
    const scope = t.signIn("A");
    const all = ids(150);
    const first = openTab(scope.api, scope, "A", all);
    await flush();
    expect(first.names()).toHaveLength(150);
    expect(unknown(first.names())).toBe(30);
    clock.now += WINDOW_MS;
    const second = openTab(scope.api, scope, "A", all);
    await flush();
    expect(unknown(second.names())).toBe(0);
    expect(t.server.reads).toHaveLength(180);
  });

  it("makes 40 reads in total for four opens in a minute with 40 pending ids", async () => {
    const t = app();
    const scope = t.signIn("A");
    for (let open = 0; open < 4; open += 1) {
      const tab = openTab(scope.api, scope, "A", ids(40));
      await flush();
      expect(tab.names()).toEqual(Array.from({ length: 40 }, () => "from_a"));
      clock.now += 10_000;
    }
    expect(t.server.reads).toHaveLength(40);
  });

  it("asks a not_found id once, and a rate_limited id not again within 60 seconds", async () => {
    const t = app();
    const scope = t.signIn("A");
    const [gone, limited] = ids(2) as [AccountId, AccountId];
    t.server.failing.set(gone, { status: 404, body: { error: "not_found" } });
    t.server.failing.set(limited, { status: 429, body: { error: "rate_limited" } });
    const asked = async () => {
      const tab = openTab(scope.api, scope, "A", [gone, limited]);
      await flush();
      expect(tab.names()).toEqual([UNKNOWN_HANDLE, UNKNOWN_HANDLE]);
      return t.server.reads.map((read) => read.id);
    };
    expect(await asked()).toEqual([gone, limited]);
    clock.now += WINDOW_MS - 1;
    expect(await asked()).toEqual([gone, limited]);
    clock.now += 1;
    expect(await asked()).toEqual([gone, limited, limited]);
    clock.now += 10 * WINDOW_MS;
    expect(await asked()).toEqual([gone, limited, limited, limited]);
  });

  it.each([
    { name: "a reply that fails the schema (invalid_response)", status: 200, body: { handle: 7 } },
    { name: "an error code the app does not know", status: 418, body: { error: "teapot" } },
  ])("asks again after 60 seconds, not sooner, after $name", async ({ status, body }) => {
    const t = app();
    const scope = t.signIn("A");
    const [odd] = ids(1) as [AccountId];
    t.server.failing.set(odd, { status, body });
    const open = async () => {
      const tab = openTab(scope.api, scope, "A", [odd]);
      await flush();
      return tab.names();
    };
    expect(await open()).toEqual([UNKNOWN_HANDLE]);
    t.server.failing.delete(odd);
    clock.now += WINDOW_MS - 1;
    expect(await open()).toEqual([UNKNOWN_HANDLE]);
    expect(t.server.reads).toHaveLength(1);
    clock.now += 1;
    expect(await open()).toEqual(["from_a"]);
    expect(t.server.reads).toHaveLength(2);
  });

  it("asks again for a lookup that has not answered in 60 seconds", async () => {
    const t = app();
    t.server.hold(tokenFor("A"));
    const scope = t.signIn("A");
    const all = ids(2);
    openTab(scope.api, scope, "A", all);
    clock.now += WINDOW_MS - 1;
    openTab(scope.api, scope, "A", all);
    expect(t.server.reads).toHaveLength(2);
    clock.now += 1;
    openTab(scope.api, scope, "A", all);
    expect(t.server.reads).toHaveLength(4);
  });

  it.each([20, 200])("has 4 reads at most on their way for %i people, and every row's own name in the end", async (count) => {
    const nameOf = (_token: string, id: string) => `name_${Number(id.slice("acct_".length))}`;
    const t = app(count, nameOf); // the fake server's per-minute limit is raised to the number of people
    t.server.hold(tokenFor("A"));
    const scope = t.signIn("A");
    const tab = openTab(scope.api, scope, "A", ids(count));
    expect(await t.server.answerInTurn()).toBe(4);
    expect(t.server.reads.map((read) => read.id)).toEqual(ids(count));
    expect(tab.names()).toEqual(ids(count).map((_, i) => `name_${i}`));
  });

  it("looks nothing up without a session scope", async () => {
    const t = app();
    const tab = openTab(t.client.forSession(tokenFor("A")), undefined, "A", ids(3));
    await flush();
    expect(tab.names()).toEqual([UNKNOWN_HANDLE, UNKNOWN_HANDLE, UNKNOWN_HANDLE]);
    expect(t.server.reads).toHaveLength(0);
  });

  it("is given the session scope by the signed-in app", () => {
    const t = app();
    const scope = t.signIn("A");
    useLoaderData([]);
    const signedIn = mountShimmed(SignedInApp, {
      api: t.client,
      session: sessionOf("A"),
      wsOrigin: "ws://127.0.0.1:3000",
      onSignOut: () => undefined,
      scope,
    });
    const [tabButton] = findAll(signedIn.render(), (element) => (element.props as { label?: string }).label === "Requests");
    (tabButton!.props as { onPress: () => void }).onPress();
    const [requests] = findAll(signedIn.render(), (element) => element.type === RequestsScreen);
    expect((requests!.props as { scope?: SessionScope }).scope).toBe(scope);
  });
});

describe("handles after a sign-out or an account change", () => {
  const shared = ids(2);
  const hidden = [UNKNOWN_HANDLE, UNKNOWN_HANDLE];

  it("returns none of the first account's handles after signing in as someone else", async () => {
    const t = app();
    const first = t.signIn("A");
    const mine = openTab(first.api, first, "A", shared);
    await flush();
    expect(mine.names()).toEqual(["from_a", "from_a"]);
    await t.signOut();
    expect(mine.names()).toEqual(hidden);
    const second = t.signIn("B");
    const theirs = openTab(second.api, second, "B", shared);
    expect(theirs.names()).toEqual(hidden);
    await flush();
    expect(theirs.names()).toEqual(["from_b", "from_b"]);
    expect(mine.names()).toEqual(hidden);
    expect(t.server.reads.slice(2).map((read) => read.token)).toEqual([tokenFor("B"), tokenFor("B")]);
  });

  it("shows nothing from a lookup that started before the sign-out and answers after it", async () => {
    const t = app();
    t.server.hold(tokenFor("A"));
    t.server.hold(tokenFor("B"));
    const first = t.signIn("A");
    const mine = openTab(first.api, first, "A", shared);
    expect(t.server.held(tokenFor("A"))).toBe(2);
    const old = handleBookFor(first)!;
    await t.signOut();
    const second = t.signIn("B");
    const theirs = openTab(second.api, second, "B", shared);
    t.server.release(tokenFor("A"));
    await flush();
    expect(mine.names()).toEqual(hidden);
    expect(shared.map((id) => old.get(id))).toEqual(hidden);
    expect(theirs.names()).toEqual(hidden);
    expect(shared.map((id) => handleBookFor(second)!.get(id))).toEqual(hidden);
    expect(t.server.held(tokenFor("B"))).toBe(2);
    t.server.release(tokenFor("B"));
    await flush();
    expect(theirs.names()).toEqual(["from_b", "from_b"]);
    expect(mine.names()).toEqual(hidden);
  });

  it("shows nothing from a lookup that answers after a 401 closed the session", async () => {
    const t = app();
    t.server.hold(tokenFor("A"));
    const scope = t.signIn("A");
    const mine = openTab(scope.api, scope, "A", shared);
    expect(t.server.held(tokenFor("A"))).toBe(2);
    const old = handleBookFor(scope)!;
    await expect(scope.api.getMyProfile()).rejects.toBeInstanceOf(ApiError);
    expect(scope.state).toBe("closed");
    t.server.release(tokenFor("A"));
    await flush();
    expect(mine.names()).toEqual(hidden);
    expect(shared.map((id) => old.get(id))).toEqual(hidden);
  });
});

describe("HandleBook", () => {
  const failingWith = (failure: unknown) =>
    jest.fn(async (): Promise<{ handle: string }> => {
      throw failure;
    });

  it.each([
    { name: "rate_limited", failure: new ApiError("rate_limited", 429), reads: 2 },
    { name: "network", failure: new ApiError("network", 0), reads: 2 },
    { name: "internal", failure: new ApiError("internal", 500), reads: 2 },
    { name: "invalid_response", failure: new ApiError("invalid_response", 200), reads: 2 },
    { name: "unauthorized", failure: new ApiError("unauthorized", 401), reads: 2 },
    { name: "unknown code", failure: new ApiError("brand_new" as ApiErrorCode, 418), reads: 2 },
    { name: "non-ApiError", failure: new Error("boom"), reads: 2 },
    { name: "not_found", failure: new ApiError("not_found", 404), reads: 1 },
    { name: "invalid_request", failure: new ApiError("invalid_request", 400), reads: 1 },
  ])("makes $reads read(s) in all when asked again a minute after a $name failure", async ({ failure, reads }) => {
    const lookup = failingWith(failure);
    const book = new HandleBook(lookup);
    book.request([FRIEND]);
    await flush();
    clock.now += WINDOW_MS - 1;
    book.request([FRIEND]);
    expect(lookup).toHaveBeenCalledTimes(1);
    clock.now += 1;
    book.request([FRIEND]);
    await flush();
    expect(lookup).toHaveBeenCalledTimes(reads);
  });

  type Answer = ReturnType<typeof deferred<{ handle: string }>>;

  /** A lookup the test answers by hand, one entry of `sent` (and of `asked`, its id) per read. */
  function handAnswered() {
    const sent: Answer[] = [];
    const asked: AccountId[] = [];
    const lookup = jest.fn((id: AccountId) => {
      const answer = deferred<{ handle: string }>();
      sent.push(answer);
      asked.push(id);
      return answer.promise;
    });
    return { sent, asked, book: new HandleBook(lookup) };
  }

  /** The id's first read has been pending for a minute, so a second one is out. */
  function askedTwice() {
    const t = handAnswered();
    t.book.request([FRIEND]);
    clock.now += WINDOW_MS;
    t.book.request([FRIEND, FRIEND]);
    expect(t.sent).toHaveLength(2);
    return { ...t, first: t.sent[0]!, second: t.sent[1]! };
  }

  it.each([
    { name: "handle", answer: (first: ReturnType<typeof deferred<{ handle: string }>>) => first.resolve({ handle: "old_name" }) },
    { name: "not_found", answer: (first: ReturnType<typeof deferred<{ handle: string }>>) => first.reject(new ApiError("not_found", 404)) },
    { name: "network failure", answer: (first: ReturnType<typeof deferred<{ handle: string }>>) => first.reject(new ApiError("network", 0)) },
  ])("keeps the newer handle when the first read's $name arrives late", async ({ answer }) => {
    const t = askedTwice();
    t.second.resolve({ handle: "new_name" });
    await flush();
    answer(t.first);
    await flush();
    clock.now += 10 * WINDOW_MS;
    t.book.request([FRIEND]);
    expect(t.book.get(FRIEND)).toBe("new_name");
    expect(t.sent).toHaveLength(2);
  });

  it("keeps a newer not_found when the first read's handle arrives late", async () => {
    const t = askedTwice();
    t.second.reject(new ApiError("not_found", 404));
    await flush();
    t.first.resolve({ handle: "old_name" });
    await flush();
    clock.now += 10 * WINDOW_MS;
    t.book.request([FRIEND]);
    expect(t.book.get(FRIEND)).toBe(UNKNOWN_HANDLE);
    expect(t.sent).toHaveLength(2);
  });

  it("shows the first read's handle if it arrives while the newer read is still pending", async () => {
    const t = askedTwice();
    t.first.resolve({ handle: "old_name" });
    await flush();
    expect(t.book.get(FRIEND)).toBe("old_name");
    clock.now += 10 * WINDOW_MS;
    t.book.request([FRIEND]);
    expect(t.sent).toHaveLength(2);
  });

  it.each(["not_found", "network"] as const)("does nothing with a superseded read's %s while the newer read is pending", async (code) => {
    const t = askedTwice();
    clock.now += WINDOW_MS / 2;
    t.first.reject(new ApiError(code, 0));
    await flush();
    clock.now += WINDOW_MS / 2 - 1;
    t.book.request([FRIEND]);
    expect(t.sent).toHaveLength(2);
    clock.now += 1;
    t.book.request([FRIEND]);
    expect(t.sent).toHaveLength(3);
    t.second.resolve({ handle: "new_name" });
    await flush();
    expect(t.book.get(FRIEND)).toBe("new_name");
  });

  it("drops the answers of both reads after close, and tells nobody", async () => {
    const t = askedTwice();
    const listener = jest.fn();
    t.book.subscribe(listener);
    t.book.close();
    t.second.resolve({ handle: "new_name" });
    t.first.resolve({ handle: "old_name" });
    await flush();
    expect(t.book.get(FRIEND)).toBe(UNKNOWN_HANDLE);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  const network = () => new ApiError("network", 0);

  it.each([
    { name: "passing", failure: network() },
    { name: "definite", failure: new ApiError("not_found", 404) },
  ])("sends the next waiting id when a read fails for a $name reason", async ({ failure }) => {
    const t = handAnswered();
    t.book.request(ids(6));
    expect(t.sent).toHaveLength(4);
    t.sent[0]!.reject(failure);
    await flush();
    expect(t.sent).toHaveLength(5);
    t.sent[1]!.reject(failure);
    await flush();
    expect(t.asked).toEqual(ids(6));
  });

  it("sends past reads that never answer after 60 seconds, and their late answers free no place", async () => {
    const t = handAnswered();
    const all = ids(10);
    t.book.request(all);
    clock.now += WINDOW_MS - 1;
    t.book.request(all);
    expect(t.sent).toHaveLength(4);
    clock.now += 1;
    expect(t.sent).toHaveLength(4); // no timer
    t.book.request(all);
    expect(t.asked.slice(4)).toEqual(all.slice(4, 8));
    t.sent[0]!.resolve({ handle: "late_name" });
    t.sent[1]!.reject(network());
    await flush();
    expect(t.book.get(all[0]!)).toBe("late_name");
    expect(t.sent).toHaveLength(8);
    t.sent[4]!.resolve({ handle: "name" });
    await flush();
    expect(t.asked.slice(8)).toEqual([all[8]]);
  });

  it("reads an id asked for twice while waiting once, and counts its 60 seconds from the sending", async () => {
    const t = handAnswered();
    const all = ids(5);
    const last = all[4]!;
    t.book.request(all);
    t.book.request([last, last]);
    clock.now += WINDOW_MS / 2;
    t.sent[0]!.resolve({ handle: "name" });
    await flush();
    t.book.request([last]);
    expect(t.asked).toEqual(all);
    clock.now += WINDOW_MS - 1;
    t.book.request([last]);
    expect(t.sent).toHaveLength(5);
    clock.now += 1;
    t.book.request([last]);
    expect(t.asked).toEqual([...all, last]);
  });

  it.each([
    { name: "handle", answer: (read: Answer) => read.resolve({ handle: "late_name" }) },
    { name: "not_found", answer: (read: Answer) => read.reject(new ApiError("not_found", 404)) },
  ])("does not send a waiting re-read after the first read's $name arrives", async ({ answer }) => {
    const t = handAnswered();
    const others = ids(4);
    t.book.request([FRIEND]);
    clock.now += WINDOW_MS;
    t.book.request([...others, FRIEND]);
    expect(t.asked).toEqual([FRIEND, ...others]);
    answer(t.sent[0]!);
    await flush();
    t.sent[1]!.resolve({ handle: "name" });
    await flush();
    expect(t.sent).toHaveLength(5);
  });

  it("sends a waiting re-read in its turn, once, after the first read's network failure", async () => {
    const t = handAnswered();
    const [others, behind] = [ids(4), ids(5)[4]!];
    t.book.request([FRIEND]);
    clock.now += WINDOW_MS;
    t.book.request([...others, FRIEND, behind]);
    t.sent[0]!.reject(network());
    await flush();
    t.book.request([FRIEND]);
    expect(t.sent).toHaveLength(5);
    for (let i = 1; i < 5; i += 1) t.sent[i]!.resolve({ handle: "name" });
    await flush();
    expect(t.asked).toEqual([FRIEND, ...others, FRIEND, behind]);
  });

  it.each([1_000, 3_600_000])("keeps 4 places when the clock is moved back %i ms, until a real minute has passed", async (back) => {
    const t = handAnswered();
    const all = ids(10);
    t.book.request(all);
    clock.now -= back;
    t.book.request(all);
    expect(t.sent).toHaveLength(4);
    t.sent[0]!.resolve({ handle: "name" });
    await flush();
    t.book.request(all);
    expect(t.sent).toHaveLength(5);
    clock.elapsed += WINDOW_MS - 1;
    t.book.request(all);
    expect(t.sent).toHaveLength(5);
    clock.elapsed += 1;
    t.book.request(all);
    expect(t.asked.slice(5)).toEqual(all.slice(5, 9));
  });

  const HOUR = 3_600_000;
  const resolveEach = async (reads: readonly Answer[]) => {
    reads.forEach((read) => read.resolve({ handle: "name" }));
    await flush();
  };

  it("gives no place back to an old read when a clock set forward is put right", async () => {
    const t = handAnswered();
    const all = ids(12);
    t.book.request(all);
    clock.now += HOUR;
    t.book.request(all.slice(4));
    clock.now -= HOUR;
    t.book.request(all.slice(4));
    expect(t.sent).toHaveLength(8);
    await resolveEach([t.sent[4]!]);
    expect(t.sent).toHaveLength(9);
    t.book.request([all[0]!]);
    expect(t.sent).toHaveLength(9);
    await resolveEach(t.sent.slice(5, 8));
    expect(t.asked.slice(8)).toEqual(all.slice(8));
    await resolveEach(t.sent.slice(8));
    expect(t.asked.slice(12)).toEqual([all[0]]);
  });

  it("notes an old read whenever it looks, also with nothing waiting", () => {
    const t = handAnswered();
    t.book.request([FRIEND]);
    clock.now += HOUR;
    t.book.request([]);
    clock.now -= HOUR;
    t.book.request([FRIEND]);
    expect(t.sent).toHaveLength(2);
  });

  /** The wall clock reads an hour ahead `times` times, and is right again from then on. */
  function aheadFor(times: number) {
    let readings = 0;
    jest.spyOn(Date, "now").mockImplementation(() => clock.now + (++readings <= times ? HOUR : 0));
  }

  it.each([
    { old: 4, asked: 8, sends: [0, 1, 2, 3, 0, 1, 2, 3] },
    { old: 1, asked: 4, sends: [0, 0, 1, 2, 3] },
  ])("decides once about $old old read(s), though the clock is put right within the request", ({ old, asked, sends }) => {
    const t = handAnswered();
    const all = ids(asked);
    t.book.request(all.slice(0, old));
    aheadFor(old);
    t.book.request(all);
    t.book.request([]);
    expect(t.asked).toEqual(sends.map((i) => all[i]));
  });

  it("lets old reads go also when a read ends, not only at a request", async () => {
    const t = handAnswered();
    const all = ids(12);
    t.book.request(all);
    clock.now += HOUR;
    await resolveEach([t.sent[0]!]);
    expect(t.sent).toHaveLength(8);
    clock.now -= HOUR;
    await resolveEach([t.sent[4]!]);
    expect(t.asked).toEqual(all.slice(0, 9));
  });

  it("asks an unanswered id again after a real minute, not because the clock was moved back", () => {
    const t = handAnswered();
    t.book.request([FRIEND]);
    clock.now -= 3_600_000;
    t.book.request([FRIEND]);
    expect(t.sent).toHaveLength(1);
    clock.elapsed += WINDOW_MS;
    t.book.request([FRIEND]);
    expect(t.sent).toHaveLength(2);
  });

  it("sends nothing that was waiting once closed, also when answers arrive late", async () => {
    const t = handAnswered();
    t.book.request(ids(8));
    t.book.close();
    t.sent[0]!.resolve({ handle: "name" });
    t.sent[1]!.reject(network());
    await flush();
    expect(t.sent).toHaveLength(4);
  });

  it("frees the place of a lookup that throws instead of rejecting", async () => {
    const lookup = jest.fn((): Promise<{ handle: string }> => {
      throw new Error("boom");
    });
    new HandleBook(lookup).request(ids(10));
    await flush();
    expect(lookup).toHaveBeenCalledTimes(10);
  });

  it("asks again when the phone's clock was moved back after the failure", async () => {
    const lookup = failingWith(new ApiError("network", 0));
    const book = new HandleBook(lookup);
    book.request([FRIEND]);
    await flush();
    clock.now -= 3_600_000;
    book.request([FRIEND]);
    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it("on close tells subscribers, drops every handle, and neither asks nor notifies again", async () => {
    let answer: (profile: { handle: string }) => void = () => undefined;
    const lookup = jest
      .fn<Promise<{ handle: string }>, [AccountId]>()
      .mockResolvedValueOnce({ handle: "from_a" })
      .mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    const changed = jest.fn();
    const listener = jest.fn();
    const book = new HandleBook(lookup, changed);
    book.subscribe(listener);
    const [known, pending] = ids(2) as [AccountId, AccountId];
    book.request([known, pending]);
    await flush();
    expect(book.get(known)).toBe("from_a");
    expect(listener).toHaveBeenCalledTimes(1);
    const version = book.getVersion();
    book.close();
    book.close();
    expect(listener).toHaveBeenCalledTimes(2);
    expect(book.getVersion()).not.toBe(version);
    expect(book.get(known)).toBe(UNKNOWN_HANDLE);
    answer({ handle: "from_a" });
    await flush();
    book.request(ids(3));
    book.subscribe(listener)();
    expect(book.get(pending)).toBe(UNKNOWN_HANDLE);
    expect(lookup).toHaveBeenCalledTimes(2);
    expect(listener).toHaveBeenCalledTimes(2);
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it("is one per session scope, and drops its handles as soon as the sign-out drain starts", async () => {
    const t = app();
    const scope = t.signIn("A");
    const book = handleBookFor(scope)!;
    expect(handleBookFor(scope)).toBe(book);
    book.request([FRIEND]);
    await flush();
    expect(book.get(FRIEND)).toBe("from_a");
    const drained = t.signOut();
    expect(book.get(FRIEND)).toBe(UNKNOWN_HANDLE);
    expect(handleBookFor(scope)).toBeNull();
    await drained;
    expect(handleBookFor(t.signIn("B"))).not.toBe(book);
  });
});
