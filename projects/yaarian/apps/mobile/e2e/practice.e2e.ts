/**
 * T-041 S7 P12: two app runtimes against a real backend. Each is what one signed-in phone holds, put together by the app's
 * own `ScopeOwner`, `callRuntimeFor` and `practiceRuntimeFor`. Started by scripts/e2e-practice-app.ts, which makes the
 * accounts and switches practice calls on in its own database.
 *
 * NOT THE APP'S OWN HERE, and why:
 * - The media port (`createLiveKitMedia`) and the native side under it: no phone, no WebRTC in Node.
 * - The event socket's wiring is written again from `SignedInApp.tsx`: it is an effect of a screen, which plain Node cannot
 *   draw. So are not run: the screens, the reload of friends, and the return to the front (`AppState`).
 */
import { randomUUID } from "node:crypto";

import type { AccountId, InstallId } from "@yaarian/shared";

import { ApiClient } from "../src/api/client";
import { PATHS } from "../src/api/endpoints";
import { ExistingAccountError } from "../src/api/errors";
import type { CallController } from "../src/calls/CallController";
import { callRuntimeFor } from "../src/calls/callScope";
import { refreshOnSocketStatus } from "../src/calls/refreshTriggers";
import { connectEvents, type SocketFactory } from "../src/events/eventSocket";
import { eventsUrl } from "../src/events/serverEvents";
import type { PracticeSession } from "../src/practice/meeting";
import { createPracticeApi } from "../src/practice/practiceApi";
import { practiceRuntimeFor } from "../src/practice/practiceScope";
import type { StoredSession } from "../src/session/sessionStore";
import { ScopeOwner, type SessionScope } from "../src/sync/sessionScope";
import { waitModel } from "../src/viewmodel/practiceWait";
import { buildRegisterRequest } from "../src/viewmodel/register";

jest.mock("../src/calls/rollout", () => ({ ...jest.requireActual("../src/calls/rollout"), PRACTICE_SCREENS_ENABLED: true }));
/** By account: the calls whose room the stand-in "joined", each with a token the server gave for it. */
const mockJoined: Record<string, string[]> = {};
jest.mock("../src/calls/liveKitMedia", () => ({
  createLiveKitMedia: ({ sessionId }: { sessionId: string }) => ({
    join: async ({ callId, token }: { callId: string; token: () => Promise<unknown> }) => {
      await token();
      mockJoined[sessionId]!.push(callId);
      const { CONNECTED_STATE, FakeHandle } = jest.requireActual("../test-support/callFakes");
      return new FakeHandle(CONNECTED_STATE);
    },
  }),
}));

interface Account {
  accountId: AccountId;
  handle: string;
  token: string;
}
const run = JSON.parse(process.env.YAARIAN_APP_E2E ?? "null") as {
  baseUrl: string;
  /** POST here: the run's own limit counters are cleared. */
  limitsUrl: string;
  requestTtlSeconds: number;
  accounts: [Account, Account, Account, Account];
};
const [ALICE, BOB, CAROL, DAVE] = run.accounts;
let apps: App[] = [];

/** The server's limits are per account and minute, and this run does many minutes' worth: only its own counters go. */
async function clearLimits(): Promise<void> {
  expect((await fetch(run.limitsUrl, { method: "POST" })).status).toBe(204);
}

async function until(what: string, holds: () => boolean, withinMs = 10_000): Promise<void> {
  const end = Date.now() + withinMs;
  while (!holds()) {
    if (Date.now() > end) throw new Error(`not within ${withinMs} ms: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

interface App {
  me: Account;
  client: ApiClient;
  scope: SessionScope;
  /** The person signs out: the app's own drain. */
  signOut(): Promise<void>;
  calls: CallController;
  practice: PracticeSession;
  /** The calls whose room the stand-in "joined", each with a token the server gave for it. */
  joined: string[];
  /** The socket is lost and no new one gets through, until `restore`. */
  cut(): void;
  restore(): void;
  close(): void;
}

/** One signed-in app start, in the order of `SignedInApp`: the calls first, then practice. */
async function start(me: Account): Promise<App> {
  const rootApi = new ApiClient({ baseUrl: run.baseUrl, getToken: () => null });
  const session = { sessionToken: me.token, accountId: me.accountId } as StoredSession;
  const owner = new ScopeOwner(rootApi, () => { throw new Error(`${me.handle}: the server refused the session`); });
  owner.opened(session);
  const scope = owner.current()!;
  const { api: client, bus } = scope;
  const joined: string[] = [];
  mockJoined[me.accountId] = joined;
  const native = { capture: { requestPermission: async () => "granted" as const } } as never;
  const runtime = callRuntimeFor(scope, { selfId: me.accountId, environment: "test", native })!;
  const calls = runtime.controller;
  const practice = practiceRuntimeFor(scope, { selfId: me.accountId, calls: runtime });
  if (practice === null) throw new Error("practice calls are not switched on in this run's app");

  let socket: ReturnType<SocketFactory> | null = null;
  let lost = false;
  let open = false;
  const disconnect = connectEvents({
    url: eventsUrl(run.baseUrl, PATHS.events),
    token: me.token,
    createSocket: (url, protocols) => {
      if (!lost) {
        socket = new WebSocket(url, protocols) as unknown as ReturnType<SocketFactory>;
        return socket;
      }
      // An attempt that fails: the app goes on trying.
      const failed: ReturnType<SocketFactory> = { onopen: null, onmessage: null, onclose: null, onerror: null, close: () => undefined };
      setTimeout(() => failed.onclose?.(), 0);
      return failed;
    },
    onEvent: (event) => bus.publish(event),
    onStatus: (status) => {
      open = status === "open";
      refreshOnSocketStatus(runtime, status);
      if (open) practice.online();
    },
  });
  const app: App = {
    me, client, scope, calls, practice, joined,
    signOut: () => owner.ending(session, "signOut"),
    cut: () => {
      lost = true;
      socket?.close();
    },
    restore: () => {
      lost = false;
    },
    close: () => {
      disconnect();
      scope.close(); // closes the call runtime with it
    },
  };
  apps = [...apps, app];
  await until(`${me.handle}: socket open and own state read`, () => open && practice.own.get() !== null);
  return app;
}

const phase = (app: App) => app.practice.snapshot().phase;
const card = (app: App) => app.practice.answer.snapshot().card;
const live = (app: App) => !["idle", "ended"].includes(app.calls.snapshot().phase);
const free = (app: App) => !live(app) && phase(app) === "none" && !app.practice.answer.snapshot().connecting;
const inCall = (app: App, callId: string | null) => app.calls.snapshot().phase === "active" && app.calls.snapshot().callId === callId;

const ask = (from: App, to: Account) =>
  expect(from.practice.ask({ to: to.accountId, name: to.handle, kind: "practice", language: "en", promptId: "practice_short" } as never))
    .toBe(true);

async function cardOf(app: App): Promise<string> {
  await until(`${app.me.handle} has a card`, () => card(app) !== null);
  return card(app)!.id;
}

async function bothInCall(a: App, b: App, withinMs = 10_000): Promise<string> {
  await until("both in the same call", () => a.calls.snapshot().phase === "active" && inCall(b, a.calls.snapshot().callId), withinMs);
  const callId = a.calls.snapshot().callId!;
  expect([a.joined.includes(callId), b.joined.includes(callId)]).toEqual([true, true]);
  return callId;
}

async function bothFree(a: App, b: App, withinMs = 10_000): Promise<void> {
  await until("both calls over", () => !live(a) && !live(b), withinMs);
  for (const app of [a, b]) app.calls.dismiss(app.calls.snapshot().gen);
  await until("both free", () => free(a) && free(b), withinMs);
}

async function hangUp(a: App, b: App): Promise<void> {
  const { gen, callId } = a.calls.snapshot();
  a.calls.hangUp(gen, callId);
  await bothFree(a, b);
}

/** The asker's text once nobody will answer, with the other's name taken out so that two of them can be compared. */
async function endText(from: App, to: Account): Promise<string> {
  await until(`${from.me.handle} hears that there is no call`, () => phase(from) === "noCall",
    (run.requestTtlSeconds + 10) * 1000);
  const text = waitModel(from.practice.snapshot())!.text.replace(to.handle, "<name>");
  from.practice.dismiss();
  await until("the text is closed", () => phase(from) === "none");
  return text;
}

beforeEach(clearLimits);
afterEach(() => {
  for (const app of apps) app.close();
  apps = [];
});

test("ask, yes, both join, hang up", async () => {
  const [a, b] = [await start(ALICE), await start(BOB)];
  ask(a, BOB);
  b.practice.answer.yes(await cardOf(b));
  await bothInCall(a, b);
  await hangUp(a, b);
});

test("'not now', no answer and 'requests off' end in what the asker may know", async () => {
  const [a, b] = [await start(ALICE), await start(BOB)];
  ask(a, BOB);
  b.practice.answer.notNow(await cardOf(b));
  const notNow = await endText(a, BOB);

  ask(a, BOB);
  await cardOf(b);
  const unanswered = await endText(a, BOB);
  await until("the card is gone", () => card(b) === null);

  const [c, d] = [await start(CAROL), await start(DAVE)];
  await d.practice.own.setRequests(false);
  expect([d.practice.own.requestsOn(), d.practice.own.get()]).toEqual([false, "ready"]); // open to me, and closed to others
  const since = Date.now();
  ask(c, DAVE);
  const held = await endText(c, DAVE);
  expect(card(d)).toBeNull();
  // Not earlier than a request lives: an early end would tell the asker that it was not simply left unanswered.
  expect(Date.now() - since).toBeGreaterThanOrEqual(run.requestTtlSeconds * 1000);
  expect([notNow, held]).toEqual([unanswered, unanswered]);
  console.log(`"not now": ${notNow}\nno answer: ${unanswered}\nheld: ${held}`);

  await d.practice.own.setRequests(true);
  expect(d.practice.own.requestsOn()).toBe(true);
  ask(c, DAVE);
  d.practice.answer.notNow(await cardOf(d));
});

test("a block while the request is open", async () => {
  const [a, c] = [await start(ALICE), await start(CAROL)];
  ask(a, CAROL);
  await cardOf(c);
  expect(await c.calls.blockPeer(ALICE.accountId)).toBe("ok");
  await until("the card is gone", () => card(c) === null);
  await endText(a, CAROL);
  expect([a.joined, c.joined]).toEqual([[], []]);
});

test("a block during the call ends it for both", async () => {
  const [a, d] = [await start(ALICE), await start(DAVE)];
  ask(a, DAVE);
  d.practice.answer.yes(await cardOf(d));
  await bothInCall(a, d);
  expect(await d.calls.blockPeer(ALICE.accountId)).toBe("ok");
  await bothFree(a, d);
});

test("cancel against yes at the same moment, 20 times: never a call that nobody ends", async () => {
  const b = await start(BOB);
  let a = await start(ALICE);
  const outcomes: Record<string, number> = {};
  for (let round = 0; round < 20; round += 1) {
    await clearLimits();
    if (round > 0 && round % 5 === 0) {
      a.close(); // the app's own limit of creates a minute: a new app start
      a = await start(ALICE);
    }
    ask(a, BOB);
    const requestId = await cardOf(b);
    await until("the asker waits", () => phase(a) === "waiting");
    // Half the rounds give the yes a head start of up to some milliseconds, so that both sides of the race are seen.
    const headStartMs = [0, 0, 2, 5, 10][round % 5]!;
    if (round % 2 === 0) a.practice.cancel();
    b.practice.answer.yes(requestId);
    if (round % 2 !== 0) {
      await new Promise((resolve) => setTimeout(resolve, headStartMs));
      a.practice.cancel();
    }
    await until(`round ${round}: nothing is under way`, () => !b.practice.answer.snapshot().connecting && phase(a) === "none");
    await bothFree(a, b);
    const said = b.practice.answer.snapshot();
    if (said.text !== null && said.answering !== null) b.practice.answer.dismiss(said.answering);
    const { status } = await createPracticeApi(a.client).one(requestId);
    outcomes[status] = (outcomes[status] ?? 0) + 1;
  }
  console.log(`cancel against yes, how the requests ended: ${JSON.stringify(outcomes)}`);
  expect(Object.keys(outcomes).every((status) => status === "accepted" || status === "cancelled")).toBe(true);

  await clearLimits();
  a.close();
  a = await start(ALICE);
  ask(a, BOB); // both are really free
  b.practice.answer.yes(await cardOf(b));
  await bothInCall(a, b);
  await hangUp(a, b);
});

test("both sockets cut while asking and saying yes: the yes is found by reading", async () => {
  const [a, b] = [await start(ALICE), await start(BOB)];
  const since = Date.now();
  ask(a, BOB);
  a.cut();
  const requestId = await cardOf(b);
  b.cut();
  b.practice.answer.yes(requestId);
  await bothInCall(a, b, 30_000);
  console.log(`sockets cut: both in the call ${Date.now() - since} ms after asking`);
  a.restore();
  b.restore();
  await hangUp(a, b); // the sockets come back, and what was missed is read
}, 90_000);

test("sign-out while waiting takes the request with it", async () => {
  const [a, b] = [await start(ALICE), await start(BOB)];
  ask(a, BOB);
  const requestId = await cardOf(b);
  await a.signOut();
  await until("the card is gone", () => card(b) === null);
  // The client of the ended session sends nothing any more, so the server is asked with a client of the test's own.
  const mine = new ApiClient({ baseUrl: run.baseUrl, getToken: () => ALICE.token });
  expect((await createPracticeApi(mine).one(requestId)).status).toBe("cancelled");
});

test("a phone with an account is asked, and only the value closes it", async () => {
  await clearLimits();
  const api = new ApiClient({ baseUrl: run.baseUrl, getToken: () => null });
  const installId = randomUUID() as InstallId;
  const request = (handle: string) => buildRegisterRequest({ handle, declaredAdult: true, acceptedTerms: true }, installId);
  const first = await api.register(request("one_phone_a"));
  // A profile makes it a used account; one that nobody could have seen is replaced without a question.
  const mine = new ApiClient({ baseUrl: run.baseUrl, getToken: () => first.sessionToken });
  await mine.saveMyProfile({ interests: [], languages: ["en"] });
  const asked: unknown = await api.register(request("one_phone_b")).catch((failure: unknown) => failure);
  expect(asked).toBeInstanceOf(ExistingAccountError);
  const second = await api.register(request("one_phone_b"), (asked as ExistingAccountError).existingAccount);
  expect(second.accountId).not.toBe(first.accountId);
});
