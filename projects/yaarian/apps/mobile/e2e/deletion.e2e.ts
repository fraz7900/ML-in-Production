/**
 * T-051 J1: deleting one's own account against a real backend. Each phone is the app's own `appOwnerFor`: its client, its
 * sign-in controller and its stored session. Started by scripts/e2e-deletion-app.ts, which requires invitation codes and a
 * lowest app version, and does what only an operator can.
 *
 * NOT THE APP'S OWN HERE: the screens, the phone's secure store (held in memory), and the event socket's wiring, written
 * again from `SignedInApp.tsx`. What only arranges a case (a friendship, a call) is sent as plain requests.
 */
import { randomBytes, randomUUID } from "node:crypto";

import type { AccountId, FriendshipId, InstallId } from "@yaarian/shared";

import { PATHS } from "../src/api/endpoints";
import { connectEvents, type SocketFactory } from "../src/events/eventSocket";
import { eventsUrl } from "../src/events/serverEvents";
import { appOwnerFor, type AppOwner } from "../src/session/appOwner";
import { SESSION_ENDED_TEXT } from "../src/session/authController";
import { SessionStore, type StoredSession } from "../src/session/sessionStore";
import { deletedText } from "../src/viewmodel/deletionTexts";
import { memoryStorage } from "../test-support/storageFakes";

const run = JSON.parse(process.env.YAARIAN_APP_E2E ?? "null") as { baseUrl: string; operatorUrl: string };
const OLD_VERSION = "0.0.9";
let sockets: (() => void)[] = [];

async function operator<T = unknown>(act: string, id = ""): Promise<T> {
  const reply = await fetch(`${run.operatorUrl}${act}?id=${encodeURIComponent(id)}`, { method: "POST" });
  expect([act, reply.status]).toEqual([act, 200]);
  return ((await reply.json()) as { result: T }).result;
}

async function until(what: string, holds: () => boolean, withinMs = 10_000): Promise<void> {
  const end = Date.now() + withinMs;
  while (!holds()) {
    if (Date.now() > end) throw new Error(`not within ${withinMs} ms: ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

interface Phone {
  app: AppOwner;
  /** What the server answered to every `DELETE /v1/account`, also to the one whose answer is lost on the way. */
  deletions: { status: number; eraseBy?: string }[];
  /** The next deletion reaches the server, `meanwhile` runs, and its answer is lost. */
  loseAnswer(meanwhile?: () => Promise<void>): void;
  /** From now on the app says an old version. */
  growOld(): void;
}

function phone(stored: Record<string, string> = {}): Phone {
  let version: string | null = null;
  let lose: (() => Promise<void>) | null = null;
  const deletions: Phone["deletions"] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const headers = new Headers(init?.headers);
    if (version !== null) headers.set("Client-Version", version);
    const reply = await fetch(input, { ...init, headers });
    if (init?.method !== "DELETE" || !String(input).endsWith(PATHS.account)) return reply;
    const body = (await reply.clone().json()) as { eraseBy?: string };
    deletions.push({ status: reply.status, ...(body.eraseBy === undefined ? {} : { eraseBy: body.eraseBy }) });
    const meanwhile = lose;
    if (meanwhile === null) return reply;
    lose = null;
    await meanwhile();
    throw new TypeError("the answer was lost");
  };
  const installId = randomUUID() as InstallId;
  const app = appOwnerFor(new SessionStore(memoryStorage(stored), () => installId),
    { origins: { http: run.baseUrl, ws: run.baseUrl.replace("http", "ws") }, fetchImpl });
  app.screenShown();
  return { app, deletions, loseAnswer: (meanwhile = async () => undefined) => { lose = meanwhile; },
    growOld: () => { version = OLD_VERSION; } };
}

const view = (p: Phone) => p.app.auth.getView();
const signedIn = (p: Phone): StoredSession => {
  const { state } = view(p);
  if (state.kind !== "signedIn") throw new Error(`not signed in: ${state.kind}`);
  return state.session;
};
const handle = () => `p_${randomBytes(6).toString("hex").replace(/\d/g, (digit) => "ghijklmnop".charAt(Number(digit)))}`;
const form = () => ({ handle: handle(), declaredAdult: true, acceptedTerms: true });

async function register(p: Phone, code?: string): Promise<string | null> {
  await operator("limits");
  return p.app.auth.register(form(), undefined, code);
}

/** A new person on a phone of their own, registered with a code and with a profile. */
async function person(): Promise<Phone> {
  const p = phone();
  await until("the phone has read its store", () => view(p).state.kind === "signedOut");
  expect(await register(p, await operator<string>("invitation"))).toBeNull();
  await p.app.api.saveMyProfile({ interests: [], languages: ["en"] });
  return p;
}

async function send(as: Phone, method: string, path: string, body?: object): Promise<{ status: number; body: unknown }> {
  await operator("limits");
  const reply = await fetch(run.baseUrl + path, { method, ...(body && { body: JSON.stringify(body) }),
    headers: { authorization: `Bearer ${signedIn(as).sessionToken}`, "client-version": "0.1.0",
      ...(body && { "content-type": "application/json" }) } });
  const text = await reply.text();
  return { status: reply.status, body: text ? (JSON.parse(text) as unknown) : null };
}
async function made(as: Phone, method: string, path: string, body?: object): Promise<{ id: string }> {
  const reply = await send(as, method, path, body);
  expect([path, reply.status < 300]).toEqual([path, true]);
  return reply.body as { id: string };
}

const ask = (from: Phone, to: Phone) =>
  made(from, "POST", "/v1/friend-requests", { to: signedIn(to).accountId, introPromptId: "new_here" });

/** Friends who have written, both with calls on, and a call that the second one has accepted. */
async function inCall(caller: Phone, callee: Phone): Promise<{ callId: string; friendshipId: string }> {
  const request = await ask(caller, callee);
  await made(callee, "POST", `/v1/friend-requests/${request.id}/actions`, { requestId: request.id, action: "accept" });
  const friendshipId = (await caller.app.api.listFriends()).items.at(-1)!.id as FriendshipId;
  for (const who of [caller, callee, caller, callee]) {
    await made(who, "POST", `/v1/friendships/${friendshipId}/messages`, { friendshipId, text: "hello" });
  }
  for (const who of [caller, callee]) {
    await made(who, "PUT", `/v1/friendships/${friendshipId}/call-consent`, { friendshipId, enabled: true });
  }
  const { id: callId } = await made(caller, "POST", "/v1/calls", { friendshipId });
  await made(callee, "POST", `/v1/calls/${callId}/actions`, { callId, action: "accept" });
  return { callId, friendshipId };
}

/** The app's socket for this sign-in: what it hears, and whether it is open. */
async function listen(p: Phone) {
  const heard = { events: [] as { type: string }[], open: false };
  const disconnect = connectEvents({
    url: eventsUrl(run.baseUrl, PATHS.events),
    token: signedIn(p).sessionToken,
    createSocket: (url, protocols) => new WebSocket(url, protocols) as unknown as ReturnType<SocketFactory>,
    onEvent: (event) => heard.events.push(event as { type: string }),
    onStatus: (status) => { heard.open = status === "open"; },
  });
  sockets = [...sockets, disconnect];
  await until("the socket is open", () => heard.open);
  return heard;
}

/** Deleted as the person sees it: signed out, and told by when. */
async function toldDeleted(p: Phone): Promise<void> {
  await until("signed out", () => view(p).state.kind === "signedOut");
  const { eraseBy } = p.deletions.at(-1)!;
  expect([view(p).goodNews, view(p).error]).toEqual([true, deletedText(eraseBy!)]);
}

afterEach(() => {
  for (const disconnect of sockets) disconnect();
  sockets = [];
});

test("a deletion answers 200 with its date; the other phone is signed out; the phone registers again with a code only", async () => {
  const me = await person();
  const { accountId, handle: name, expiresAt } = signedIn(me);
  const sessionToken = await operator<string>("session", accountId);
  const other = phone({ "yaarian.session": JSON.stringify({ accountId, handle: name, sessionToken, expiresAt }) });
  await until("the other phone is signed in", () => view(other).state.kind === "signedIn");

  await me.app.auth.deleteAccount();
  await toldDeleted(me);
  expect(me.deletions.map(({ status }) => status)).toEqual([200]);
  const days = (Date.parse(me.deletions[0]!.eraseBy!) - Date.now()) / 86_400_000;
  expect([days > 29.9, days <= 30]).toEqual([true, true]);

  await expect(other.app.api.getMyProfile()).rejects.toMatchObject({ status: 401 });
  await until("the other phone is signed out", () => view(other).state.kind === "signedOut");
  expect(view(other).error).toBe(SESSION_ENDED_TEXT);

  await register(me);
  expect([view(me).state.kind, view(me).invited]).toEqual(["signedOut", true]);
  // No question about an old account: the registration with the code goes straight in.
  expect(await register(me, await operator<string>("invitation"))).toBeNull();
  expect(signedIn(me).accountId).not.toBe(accountId);
});

test("the answer is lost while the socket is open: other requests get 401, the second try the same 200 and date", async () => {
  const me = await person();
  const heard = await listen(me);
  let beside: number | undefined;
  me.loseAnswer(async () => {
    beside = await me.app.api.getMyProfile().then(() => 200, (error: { status: number }) => error.status);
  });
  await me.app.auth.deleteAccount(); // the app asks the second time by itself
  await toldDeleted(me);
  expect(beside).toBe(401);
  expect(me.deletions).toEqual([me.deletions[0], me.deletions[0]]);
  expect(me.deletions[0]!.status).toBe(200);
  await until("the server closed the socket", () => !heard.open);
});

test("the answer is lost and nothing else is heard: nobody knows, until the next 401 asks again", async () => {
  const me = await person();
  me.loseAnswer();
  await me.app.auth.deleteAccount();
  expect([view(me).state.kind, view(me).deletion]).toEqual(["signedIn", "unknown"]);
  await expect(me.app.api.listFriends()).rejects.toMatchObject({ status: 401 });
  await toldDeleted(me);
  expect(me.deletions).toEqual([me.deletions[0], me.deletions[0]]);
});

test("a suspended person and an app that is too old can delete", async () => {
  const barred = await person();
  await operator("suspend", signedIn(barred).accountId);
  await expect(barred.app.api.listFriends()).rejects.toMatchObject({ status: 403, code: "suspended" });
  await barred.app.auth.deleteAccount();
  await toldDeleted(barred);

  const old = await person();
  old.growOld();
  await expect(old.app.api.discover({ interests: [], languages: ["en"], limit: 10 }))
    .rejects.toMatchObject({ status: 403, code: "client_too_old" });
  await old.app.auth.deleteAccount();
  await toldDeleted(old);
});

test("after a 503 before anything happened the account lives", async () => {
  const [me, friend] = [await person(), await person()];
  const { callId } = await inCall(me, friend);
  const { accountId } = signedIn(me);
  await operator("hold", callId);
  try {
    await me.app.auth.deleteAccount();
  } finally {
    await operator("release");
  }
  expect(me.deletions).toEqual([{ status: 503 }]);
  expect([view(me).state.kind, view(me).deletion]).toEqual(["signedIn", "unknown"]);
  expect(await operator("account", accountId)).toEqual({ status: "active", erasures: 0 });
  expect((await me.app.api.listFriends()).items).toHaveLength(1);
  me.app.auth.forgetDeletion();
  await made(me, "POST", `/v1/calls/${callId}/actions`, { callId, action: "end" });
});

/** Everything the two others can read and hear of somebody, with what differs between two such people named by role. */
async function seenOfThem(leave: (actor: Phone, friend: Phone, asker: Phone) => Promise<void>) {
  const [actor, friend, asker] = [await person(), await person(), await person()];
  await ask(asker, actor);
  const { callId, friendshipId } = await inCall(actor, friend);
  const [byFriend, byAsker] = [await listen(friend), await listen(asker)];
  const { accountId: id, handle: name } = signedIn(actor);
  await leave(actor, friend, asker);
  // At once, as somebody who was in the call would: the room may not be closed yet.
  const end = await send(friend, "POST", `/v1/calls/${callId}/actions`, { callId, action: "end" });
  await new Promise((resolve) => setTimeout(resolve, 1_500));
  const reads = [end,
    await send(friend, "GET", "/v1/friendships"),
    await send(friend, "GET", `/v1/friendships/${friendshipId}/messages`),
    await send(friend, "GET", `/v1/calls/${callId}`),
    await send(friend, "GET", `/v1/profiles/${id}`),
    await send(friend, "GET", "/v1/friend-requests"),
    await send(asker, "GET", "/v1/friend-requests"),
    await send(asker, "GET", `/v1/profiles/${id}`),
  ];
  const roles = new Map<string, string>([[id as AccountId, "<actor>"], [name, "<actor's name>"], [callId, "<call>"],
    [friendshipId, "<friendship>"]]);
  for (const [role, who] of [["<friend", friend], ["<asker", asker]] as const) {
    roles.set(signedIn(who).accountId, `${role}>`).set(signedIn(who).handle, `${role}'s name>`);
  }
  const named = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(named);
    if (value !== null && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, named(entry)]));
    }
    if (typeof value !== "string") return value;
    if (/^\d{4}-\d\d-\d\dT/.test(value)) return "<time>";
    return roles.get(value) ?? value.replace(/^(evt|freq|msg)_.*/, "<$1>");
  };
  return { seen: named({ reads, friend: byFriend.events, asker: byAsker.events }), types: byFriend.events.map((e) => e.type) };
}

test("a friend, an open request and a running call look as after a block", async () => {
  const blocked = await seenOfThem(async (actor, friend, asker) => {
    await operator("limits");
    await actor.app.api.block({ accountId: signedIn(friend).accountId });
    await actor.app.api.block({ accountId: signedIn(asker).accountId });
  });
  const deleted = await seenOfThem(async (actor) => {
    await actor.app.auth.deleteAccount();
    await toldDeleted(actor);
  });
  expect(blocked.types).toContain("call.ended");
  expect(deleted.seen).toStrictEqual(blocked.seen);
});
