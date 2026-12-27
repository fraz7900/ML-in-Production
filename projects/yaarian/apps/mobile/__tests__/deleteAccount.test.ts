/** T-052 E9a: deleting one's own account: the request, what happens to the sign-in, and the words. */
import { AccountId } from "@yaarian/shared";

import { ApiClient } from "../src/api/client";
import { appOwnerFor } from "../src/session/appOwner";
import { SessionStore } from "../src/session/sessionStore";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { SESSION_ENDED_TEXT } from "../src/viewmodel/accountTexts";
import * as words from "../src/viewmodel/deletionTexts";
import { INSTALL_ID, jsonResponse } from "../test-support/fixtures";
import { flush } from "../test-support/mediaFakes";
import { renewAnyway } from "../test-support/renew";
import { deferred, memoryStorage, sessionOf } from "../test-support/storageFakes";

jest.mock("expo-crypto", () => ({ randomUUID: jest.fn() }));
jest.mock("expo-secure-store", () => ({ getItemAsync: jest.fn(), setItemAsync: jest.fn(), deleteItemAsync: jest.fn() }));

const ORIGINS = { http: "https://api.example.test", ws: "wss://api.example.test" };
const KEY = "yaarian.session";
const DELETE = "DELETE /v1/account";
const ERASE_BY = "2027-01-24T12:00:00.000Z";
const DAY = 24 * 60 * 60 * 1000;

const deleted = () => jsonResponse({ eraseBy: ERASE_BY });
/** A registration's answer for the next account. */
const registered = () => {
  const { accountId, sessionToken, expiresAt } = sessionOf("B");
  return jsonResponse({ accountId, sessionToken, expiresAt, handle: "other_one", ageAssurance: "declared" }, 201);
};
const ours401 = () => jsonResponse({ error: "unauthorized" }, 401);

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** The running app's owner with a stored sign-in. `remove` answers the deletion, `other` every other question. */
async function phone() {
  const storage = memoryStorage({ "yaarian.installId": INSTALL_ID, [KEY]: JSON.stringify(sessionOf("A")) });
  const store = new SessionStore(storage, () => INSTALL_ID);
  const server = {
    remove: deleted as () => Response | Promise<Response>,
    other: null as null | (() => Response),
    barred: false,
    status: null as null | (() => Promise<Response>),
  };
  const sent: { line: string; init: RequestInit }[] = [];
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.slice(ORIGINS.http.length);
    sent.push({ line: `${init.method} ${path}`, init });
    if (path === "/v1/account") return server.remove();
    if (path === "/v1/session/renew") return jsonResponse({ expiresAt: new Date(Date.now() + 365 * DAY).toISOString() });
    if (path === "/v1/account/status" && server.status !== null) return server.status();
    if (path === "/v1/account/status") return jsonResponse(server.barred ? { status: "suspended", until: null, reason: "spam" } : { status: "active" });
    return server.other === null ? jsonResponse({ items: [] }) : server.other();
  }) as unknown as typeof fetch;
  const owner = appOwnerFor(store, { origins: ORIGINS, fetchImpl });
  owner.screenShown();
  await flush();
  const lines = () => sent.map(({ line }) => line);
  const count = (line: string) => lines().filter((entry) => entry === line).length;
  const state = () => owner.auth.getView().state.kind;
  /** Another request of the app, answered as `reply` says. */
  const elsewhere = async (reply: () => Response) => {
    server.other = reply;
    await owner.scopes.current()?.api.listFriends().catch(() => undefined);
    await flush();
  };
  const remove = async () => {
    await owner.auth.deleteAccount();
    await owner.auth.settled();
    await flush();
  };
  return { ...owner, store, storage, server, sent, lines, count, state, elsewhere, remove };
}

describe("the words", () => {
  it("are those of the brief, word for word", () => {
    const { deletedText, ...texts } = words;
    expect(texts).toEqual({
      DELETE_ENTRY: "Delete my account",
      DELETE_INSTEAD: "Delete it instead",
      DELETE_TITLE: "Delete your account?",
      DELETE_SENTENCES: [
        "Your profile disappears at once and you are signed out.",
        "Your friends are not told, and your chats disappear for them too.",
        "Within 3 days we erase your chats, for both sides.",
        "Within 30 days we erase your profile, your requests and your calls.",
        "If a call was not closed properly, the record that it took place can stay longer, without anything that was said.",
        "Your name stays taken, so that nobody can pass for you.",
        "We also keep the dates of your account, who blocked whom, and what our team decided about your account.",
        "Reports by you or about you stay for a limited time, with a copy of the message or the bio they are about.",
        "A report that we have to keep as evidence can stay longer, without a fixed end.",
        "A suspension or ban stays.",
        "This can't be undone.",
        "We can't bring the account back.",
        "To come back later you may need a new invitation code.",
      ],
      KEEP_ACCOUNT: "Keep my account",
      DELETE_FOR_GOOD: "Delete for good",
      DELETING_TEXT: "Deleting your account…",
      DELETE_UNKNOWN_TEXT: "We don't know if your account was deleted. Please try again.",
      DELETED_UNERASED_TEXT: "Your account is deleted, but this phone couldn't forget it. It can no longer be opened.",
      NOT_NOW_INSTEAD: "Not now",
    });
    const date = new Date(ERASE_BY).toLocaleDateString(undefined, { dateStyle: "long" });
    expect(deletedText(ERASE_BY)).toBe(`Your account is deleted.\nYour chats are erased within 3 days, your profile, requests and calls by ${date}.\nIf a call was not closed properly, the record that it took place can stay longer.`);
  });
});

describe("the request", () => {
  const client = (reply: () => Response) => {
    const sent: { url: string; init: RequestInit }[] = [];
    const fetchImpl = (async (url: string, init: RequestInit) => (sent.push({ url, init }), reply())) as unknown as typeof fetch;
    return { api: new ApiClient({ baseUrl: ORIGINS.http, getToken: () => sessionOf("A").sessionToken, fetchImpl }), sent };
  };

  it("is one DELETE of the account without a body, signed in; the answer says until when", async () => {
    const t = client(() => jsonResponse({ eraseBy: ERASE_BY, later: "field" }));
    await expect(t.api.deleteAccount()).resolves.toEqual({ eraseBy: ERASE_BY });
    expect(t.sent.map(({ url, init }) => [init.method, url, init.body])).toEqual([["DELETE", `${ORIGINS.http}/v1/account`, undefined]]);
    expect((t.sent[0]!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${sessionOf("A").sessionToken}`);
  });

  it.each<[string, () => Response]>([
    ["a 204", () => new Response(null, { status: 204 })],
    ["another 2xx", () => jsonResponse({ eraseBy: ERASE_BY }, 202)],
    ["no time", () => jsonResponse({})],
    ["a page", () => new Response("<html/>", { status: 200 })],
  ])("takes %s for no answer about the deletion", async (_name, reply) => {
    await expect(client(reply).api.deleteAccount()).rejects.toMatchObject({ code: "invalid_response" });
  });
});

describe("after the 200", () => {
  it("clears what the phone holds, sends nothing more and says until when it is erased", async () => {
    const t = await phone();
    const scope = t.scopes.current()!;
    const outbox = safetyOutboxFor(scope)!;
    outbox.keep({ kind: "block", accountId: AccountId.parse(sessionOf("B").accountId) }, "someone");
    expect(outbox.getSnapshot()).toHaveLength(1);
    await t.remove();
    expect([t.state(), t.auth.getView().error, t.storage.data.has(KEY)]).toEqual(["signedOut", words.deletedText(ERASE_BY), false]);
    expect([scope.state, t.scopes.current(), outbox.getSnapshot()]).toEqual(["closed", null, []]);
    expect(t.lines().at(-1)).toBe(DELETE);
    expect([t.count("DELETE /v1/session"), t.auth.getView().deletion]).toEqual([0, null]);
  });

  it("nothing is cleared or written before the answer, and no way signs out meanwhile", async () => {
    const t = await phone();
    const reply = deferred<Response>();
    t.server.remove = () => reply.promise;
    const written = () => t.storage.log.filter((entry) => !entry.startsWith("get "));
    const before = written().length;
    const first = t.auth.deleteAccount();
    await flush();
    await t.auth.deleteAccount();
    await t.auth.signOut();
    await flush();
    expect([t.state(), t.auth.getView().deletion, t.count(DELETE), t.count("DELETE /v1/session")]).toEqual(["signedIn", "sending", 1, 0]);
    expect([written().length - before, t.scopes.current()!.state]).toEqual([0, "open"]);
    reply.resolve(deleted());
    await first;
    expect(t.state()).toBe("signedOut");
  });

  it("when the phone cannot erase its data it says so, and `Try again` ends at the deleted account", async () => {
    const t = await phone();
    const erase = t.storage.deleteItem;
    t.storage.deleteItem = async () => {
      throw new Error("locked");
    };
    await t.remove();
    expect(t.auth.getView()).toMatchObject({ state: { kind: "signingOut", failed: true }, error: words.DELETED_UNERASED_TEXT });
    await t.auth.retrySignOut();
    expect(t.auth.getView().error).toBe(words.DELETED_UNERASED_TEXT);
    t.storage.deleteItem = erase;
    await t.auth.retrySignOut();
    expect([t.state(), t.auth.getView().error, t.storage.data.has(KEY)]).toEqual(["signedOut", words.deletedText(ERASE_BY), false]);
  });

  it("a suspended person may delete too", async () => {
    const t = await phone();
    t.server.barred = true;
    t.auth.suspended(sessionOf("A").sessionToken);
    await flush();
    await t.remove();
    expect([t.state(), t.auth.getView().barred, t.auth.getView().error]).toEqual(["signedOut", null, words.deletedText(ERASE_BY)]);
  });

  it("a later sign-out says nothing of a deletion", async () => {
    const t = await phone();
    await t.remove();
    t.server.other = registered;
    await t.auth.register({ handle: "other_one", declaredAdult: true, acceptedTerms: true });
    await t.auth.settled();
    expect([t.state(), t.auth.getView().error]).toEqual(["signedIn", null]);
    await t.auth.signOut();
    expect(t.auth.getView().error).not.toBe(words.deletedText(ERASE_BY));
    expect(t.auth.getView().goodNews).toBe(false);
  });
});

describe("without the 200", () => {
  it.each<[string, () => Response | Promise<Response>]>([
    ["no answer", () => Promise.reject(new TypeError("Network request failed"))],
    ["a fetch that throws at once", () => {
      throw new TypeError("Network request failed");
    }],
    ["a 503", () => new Response(null, { status: 503 })],
    ["an unreadable 200", () => new Response("<html/>", { status: 200 })],
    ["a proxy's 401", () => new Response("<html/>", { status: 401 })],
  ])("after %s the sign-in stays, and a second try may succeed", async (_name, reply) => {
    const t = await phone();
    t.server.remove = reply;
    await t.remove();
    expect([t.state(), t.auth.getView().deletion, t.storage.data.has(KEY), t.scopes.current()!.state]).toEqual(["signedIn", "unknown", true, "open"]);
    t.server.remove = deleted;
    await t.remove();
    expect([t.state(), t.count(DELETE)]).toEqual(["signedOut", 2]);
  });

  it("waits 10 seconds, no less, and then gives the request up", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
    const t = await phone();
    const reply = deferred<Response>();
    t.server.remove = () => reply.promise;
    const asked = t.auth.deleteAccount();
    await jest.advanceTimersByTimeAsync(9_999);
    expect(t.auth.getView().deletion).toBe("sending");
    await jest.advanceTimersByTimeAsync(1);
    await asked;
    expect([t.auth.getView().deletion, t.sent.at(-1)!.init.signal!.aborted]).toEqual(["unknown", true]);
    reply.resolve(deleted()); // too late: nothing changes
    await flush();
    expect([t.state(), t.storage.data.has(KEY)]).toEqual(["signedIn", true]);
  });

  it("our 401 ends the sign-in with today's words and claims no deletion", async () => {
    const t = await phone();
    t.server.remove = ours401;
    await t.remove();
    expect([t.state(), t.auth.getView().error, t.auth.getView().deletion, t.storage.data.has(KEY)]).toEqual(["signedOut", SESSION_ENDED_TEXT, null, false]);
  });
});

describe("our 401 to another request while the deletion is out", () => {
  /** `answer` answers the request that is out when the 401 comes; `later` every one (by default the same). */
  async function held(answer: () => Response, later: () => Response = answer) {
    const t = await phone();
    const reply = deferred<Response>();
    t.server.remove = () => reply.promise;
    const asked = t.auth.deleteAccount();
    await flush();
    await t.elsewhere(ours401);
    expect([t.state(), t.auth.getView().deletion, t.storage.data.has(KEY)]).toEqual(["signedIn", "sending", true]);
    t.server.remove = later;
    reply.resolve(answer());
    await asked;
    await t.auth.settled();
    await flush();
    return t;
  }

  it("is held: the 200 says that the account is deleted", async () => {
    const t = await held(deleted);
    expect([t.state(), t.auth.getView().error]).toEqual(["signedOut", words.deletedText(ERASE_BY)]);
  });

  it.each<[string, () => Response]>([
    ["a 503", () => new Response(null, { status: 503 })],
    ["something unreadable", () => new Response("<html/>", { status: 200 })],
  ])("after %s the deletion is asked once more: still unknown, and the key stays", async (_name, answer) => {
    const t = await held(answer);
    expect([t.state(), t.auth.getView().deletion, t.storage.data.has(KEY), t.count(DELETE)]).toEqual(["signedIn", "unknown", true, 2]);
  });

  it("our own 401 to the deletion ends the sign-in at once", async () => {
    const t = await held(ours401);
    expect([t.state(), t.auth.getView().error, t.count(DELETE)]).toEqual(["signedOut", SESSION_ENDED_TEXT, 1]);
  });

  it.each<[string, () => Response, string]>([
    ["200: the good news", deleted, words.deletedText(ERASE_BY)],
    ["our 401: the sign-in is over", ours401, SESSION_ENDED_TEXT],
  ])("the second question may answer %s", async (_name, second, said) => {
    const t = await held(() => new Response(null, { status: 503 }), second);
    expect([t.state(), t.auth.getView().error, t.count(DELETE), t.storage.data.has(KEY)]).toEqual(["signedOut", said, 2, false]);
  });

  it("no answer twice: nobody knows, after 10 seconds each", async () => {
    jest.useFakeTimers({ doNotFake: ["setImmediate", "nextTick", "queueMicrotask"] });
    const t = await phone();
    t.server.remove = () => new Promise<Response>(() => undefined);
    const asked = t.auth.deleteAccount();
    await flush();
    await t.elsewhere(ours401);
    await jest.advanceTimersByTimeAsync(10_000);
    await jest.advanceTimersByTimeAsync(10_000);
    await asked;
    expect([t.auth.getView().deletion, t.count(DELETE), t.storage.data.has(KEY)]).toEqual(["unknown", 2, true]);
  });

  it("a proxy's 401 counts for nothing", async () => {
    const t = await phone();
    const reply = deferred<Response>();
    t.server.remove = () => reply.promise;
    const asked = t.auth.deleteAccount();
    await flush();
    await t.elsewhere(() => new Response("<html/>", { status: 401 }));
    reply.resolve(new Response(null, { status: 503 }));
    await asked;
    expect([t.state(), t.auth.getView().deletion]).toEqual(["signedIn", "unknown"]);
  });

  it("after `We don't know` our 401 asks once more, and only one question is out", async () => {
    const t = await phone();
    t.server.remove = () => new Response(null, { status: 503 });
    await t.remove();
    const reply = deferred<Response>();
    t.server.remove = () => reply.promise;
    const token = sessionOf("A").sessionToken;
    void t.auth.sessionRejected(token);
    void t.auth.sessionRejected(token);
    await flush();
    expect([t.count(DELETE), t.auth.getView().deletion]).toEqual([2, "sending"]);
    t.server.remove = () => new Response(null, { status: 503 });
    reply.resolve(deleted());
    await flush();
    await t.auth.settled();
    expect([t.state(), t.auth.getView().error, t.count(DELETE)]).toEqual(["signedOut", words.deletedText(ERASE_BY), 2]);
  });

  it.each<[string, (t: Awaited<ReturnType<typeof phone>>) => unknown]>([
    ["nothing was asked", () => undefined],
    ["`Keep my account` took the wish back", async (t) => (await unanswered(t), t.auth.forgetDeletion())],
    ["the account answered `active` since", async (t) => (await unanswered(t), later(30_000), t.auth.checkAccount())],
    ["the sign-in was renewed since", async (t) => (await unanswered(t), later(30_000), renewAnyway(t.auth, sessionOf("A").sessionToken))],
  ])("without a wish to delete a 401 never asks for a deletion: %s", async (_name, before) => {
    const t = await phone();
    await before(t);
    await flush();
    const asked = t.count(DELETE);
    expect(t.auth.getView().deletion).toBeNull();
    await t.elsewhere(ours401);
    await t.auth.settled();
    expect([t.state(), t.auth.getView().error, t.count(DELETE)]).toEqual(["signedOut", SESSION_ENDED_TEXT, asked]);
  });

  /** Moves the clock that the controller measures with. */
  function later(ms: number) {
    const then = performance.now() + ms;
    jest.spyOn(performance, "now").mockImplementation(() => then);
  }

  it.each<[string, (t: Awaited<ReturnType<typeof phone>>) => unknown]>([
    ["a status `active`", (t) => t.auth.checkAccount()],
    ["a renewal", (t) => renewAnyway(t.auth, sessionOf("A").sessionToken)],
  ])("143: %s ends the doubt only when asked 30 seconds after the request was given up", async (_name, ask) => {
    jest.spyOn(performance, "now").mockReturnValue(1_000);
    const t = await phone();
    await unanswered(t);
    later(29_999);
    await ask(t);
    await flush();
    expect(t.auth.getView().deletion).toBe("unknown");
    later(1);
    await ask(t);
    await flush();
    expect(t.auth.getView().deletion).toBeNull();
  });

  it("143: an `active` asked too early ends nothing, however late its answer comes", async () => {
    jest.spyOn(performance, "now").mockReturnValue(1_000);
    const t = await phone();
    await unanswered(t);
    later(29_999);
    const status = deferred<Response>();
    t.server.status = () => status.promise;
    const checked = t.auth.checkAccount();
    await flush();
    later(1);
    status.resolve(jsonResponse({ status: "active" }));
    await checked;
    expect(t.auth.getView().deletion).toBe("unknown");
  });

  it("145: a status `suspended` does not end the doubt", async () => {
    const t = await phone();
    await unanswered(t);
    later(30_000);
    t.server.barred = true;
    await t.auth.checkAccount();
    expect(t.auth.getView().deletion).toBe("unknown");
  });

  it("142: between the two requests nothing says that nobody knows", async () => {
    const t = await phone();
    const reply = deferred<Response>();
    t.server.remove = () => reply.promise;
    const seen: unknown[] = [];
    t.auth.subscribe(() => seen.push(t.auth.getView().deletion));
    const asked = t.auth.deleteAccount();
    await flush();
    await t.elsewhere(ours401);
    t.server.remove = () => new Response(null, { status: 503 });
    reply.resolve(new Response(null, { status: 503 }));
    await asked;
    expect(seen.filter((state, at) => state !== seen[at - 1])).toEqual(["sending", "unknown"]);
    expect(t.count(DELETE)).toBe(2);
  });

  it("144: `Not now` after our 401 was heard ends the sign-in with today's words", async () => {
    const t = await phone();
    await unanswered(t);
    await t.elsewhere(ours401);
    await t.auth.settled();
    expect([t.state(), t.auth.getView().deletion, t.count(DELETE)]).toEqual(["signedIn", "unknown", 2]);
    t.auth.forgetDeletion();
    await t.auth.settled();
    expect([t.state(), t.auth.getView().error, t.storage.data.has(KEY), t.count(DELETE)]).toEqual(["signedOut", SESSION_ENDED_TEXT, false, 2]);
  });

  it("145: a 401 heard during the second request asks no third time", async () => {
    const t = await phone();
    const replies = [deferred<Response>(), deferred<Response>()];
    let sent = 0;
    t.server.remove = () => replies[sent++]?.promise ?? new Response(null, { status: 503 });
    const asked = t.auth.deleteAccount();
    for (const reply of replies) {
      await flush();
      void t.auth.sessionRejected(sessionOf("A").sessionToken);
      reply.resolve(new Response(null, { status: 503 }));
    }
    await asked;
    await flush();
    expect([t.count(DELETE), t.auth.getView().deletion]).toEqual([2, "unknown"]);
  });

  async function unanswered(t: Awaited<ReturnType<typeof phone>>) {
    t.server.remove = () => new Response(null, { status: 503 });
    await t.remove();
  }

  it("an `active` asked before the failure ends nothing", async () => {
    const t = await phone();
    const status = deferred<Response>();
    const reply = deferred<Response>();
    t.server.status = () => status.promise;
    t.server.remove = () => reply.promise;
    const asked = t.auth.deleteAccount();
    const checked = t.auth.checkAccount();
    await flush();
    reply.resolve(new Response(null, { status: 503 }));
    await asked;
    status.resolve(jsonResponse({ status: "active" }));
    await checked;
    expect(t.auth.getView().deletion).toBe("unknown");
  });

  it("a date that cannot be written stops nothing: the plain date stands there", async () => {
    const t = await phone();
    jest.spyOn(Date.prototype, "toLocaleDateString").mockImplementation(() => {
      throw new RangeError("dateStyle");
    });
    await t.remove();
    expect([t.state(), t.storage.data.has(KEY)]).toEqual(["signedOut", false]);
    expect(t.auth.getView().error).toContain("2027-01-24");
  });

  it("an account whose key could not be saved leaves no quiet hours behind (F-T-052-114)", async () => {
    const t = await phone();
    await t.auth.signOut();
    const write = t.storage.setItem;
    t.storage.setItem = async (key, value) => {
      if (key === KEY) throw new Error("full");
      await write(key, value);
    };
    t.server.other = registered;
    await t.auth.register({ handle: "other_one", declaredAdult: true, acceptedTerms: true });
    await t.auth.settled();
    await t.store.saveQuietWindow(sessionOf("B"), { accountId: sessionOf("B").accountId, startLocalMinute: 1320, endLocalMinute: 420, confirmedUtc: { startUtcMinute: 180, endUtcMinute: 720 } } as never);
    t.server.other = null;
    await t.remove();
    expect([...t.storage.data.keys()]).toEqual(["yaarian.installId"]);
  });

  it("a held 401 is forgotten with its request: the next try starts clean", async () => {
    const t = await phone();
    const reply = deferred<Response>();
    t.server.remove = () => reply.promise;
    const asked = t.auth.deleteAccount();
    await flush();
    await t.elsewhere(ours401);
    reply.resolve(deleted());
    await asked;
    await t.auth.settled();
    t.server.other = registered;
    await t.auth.register({ handle: "other_one", declaredAdult: true, acceptedTerms: true });
    await t.auth.settled();
    t.server.other = null;
    t.server.remove = () => new Response(null, { status: 503 });
    const before = t.count(DELETE);
    await t.remove();
    expect([t.state(), t.auth.getView().deletion, t.count(DELETE) - before]).toEqual(["signedIn", "unknown", 1]);
  });
});
