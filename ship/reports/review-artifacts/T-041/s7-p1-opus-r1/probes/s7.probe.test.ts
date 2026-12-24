// Reviewer's probes for T-041 S7 P1 and P2a. Real adapters and real client; only fetch is a stand-in.
import { ApiClient } from "../../../projects/yaarian/apps/mobile/src/api/client";
import { createCallApi, createPracticeCallApi } from "../../../projects/yaarian/apps/mobile/src/calls/callApi";
import { createPracticeApi, practiceFailure } from "../../../projects/yaarian/apps/mobile/src/practice/practiceApi";
import { newRequestKey } from "../../../projects/yaarian/apps/mobile/src/session/installId";
import { openScope } from "../../../projects/yaarian/apps/mobile/src/sync/sessionScope";
import { CALL_ID, FRIEND, INSTALL_ID, ME, TOKEN, jsonResponse } from "../../../projects/yaarian/apps/mobile/test-support/fixtures";

const ID = `treq_${"T".repeat(22)}`;
const request = {
  id: ID, kind: "practice", requester: ME, recipient: FRIEND, language: "ur", promptId: "practice_short",
  status: "pending", createdAt: "2026-12-16T12:00:00.000Z", expiresAt: "2026-12-16T12:01:00.000Z",
};
const choice = { kind: "practice", to: FRIEND, language: "ur", promptId: "practice_short", idempotencyKey: INSTALL_ID };
const call = {
  id: CALL_ID, kind: "practice", requestId: ID, caller: ME, callee: FRIEND, language: "ur", state: "accepted",
  createdAt: "2026-12-16T12:00:00.000Z", endsAt: "2026-12-16T12:30:00.000Z",
};
const base = "https://api.example.test";
type Reply = (init: RequestInit) => Response | Promise<Response>;
const clientOf = (reply: Reply, handlers = {}) =>
  new ApiClient({ baseUrl: base, getToken: () => TOKEN, fetchImpl: (async (_: string, init: RequestInit) => await reply(init)) as unknown as typeof fetch, ...handlers });
const errorOf = async (work: Promise<unknown>) => await work.then(() => { throw new Error("resolved"); }, (error: unknown) => error);
const textOf = (error: unknown) => { const e = error as Error; return `${e.name} ${e.message} ${e.stack ?? ""} ${JSON.stringify(e)}`; };

describe("what each reply of the server at 01622cff becomes", () => {
  it.each([
    [400, { error: "invalid_request" }], [400, { error: "bad_request" }], [404, { error: "not_found" }],
    [409, { error: "conflict" }], [409, { error: "practice_off" }], [409, { error: "email_not_confirmed" }], [409, { error: "not_available" }],
    [429, { error: "day_limit" }], [429, { error: "person_limit" }], [429, { error: "rate_limited" }],
    [500, { error: "internal" }], [503, { error: "internal" }], [502, "<html>"], [504, undefined],
    [403, "<html>"], [408, "<html>"], [413, "<html>"], [426, { error: "upgrade_required" }], [426, "<html>"],
    [401, { error: "unauthorized" }], [401, "<html>"], [429, "<html>"], [409, "<html>"], [302, "<html>"],
  ])("%i %j", async (status, body) => {
    const heard: string[] = [];
    const client = clientOf(() => jsonResponse(body, status), { onUnauthorized: () => heard.push("ours"), onForeignUnauthorized: () => heard.push("foreign") });
    const made = practiceFailure(await errorOf(createPracticeApi(client).create(choice)));
    const accepted = practiceFailure(await errorOf(createPracticeCallApi(client).accept(ID)));
    expect(accepted).toEqual(made);
    process.stdout.write(`REPLY ${status} ${JSON.stringify(body)} -> ${JSON.stringify(made)} ${heard.join(",")}\n`);
  });

  it("takes every state of a request in a repeated create, a cancel and a read", async () => {
    for (const own of [{ status: "pending" }, { status: "accepted", callId: CALL_ID }, { status: "cancelled" }, { status: "closed" }]) {
      const api = createPracticeApi(clientOf(() => jsonResponse({ ...request, ...own })));
      await expect(api.create(choice)).resolves.toMatchObject(own);
      await expect(api.act(ID, "cancel")).resolves.toMatchObject(own);
      await expect(api.one(ID)).resolves.toMatchObject(own);
    }
  });

  it("takes 200 requests in a list and refuses 201", async () => {
    const items = (count: number) => Array.from({ length: count }, () => request);
    await expect(createPracticeApi(clientOf(() => jsonResponse({ items: items(200) }))).list()).resolves.toHaveLength(200);
    await expect(createPracticeApi(clientOf(() => jsonResponse({ items: items(201) }))).list()).rejects.toMatchObject({ code: "invalid_response" });
  });

  it("one item of a later kind or sentence makes the whole list unreadable", async () => {
    for (const later of [{ kind: "open" }, { promptId: "practice_exam" }]) {
      const api = createPracticeApi(clientOf(() => jsonResponse({ items: [request, { ...request, ...later }] })));
      expect(practiceFailure(await errorOf(api.list()))).toEqual({ kind: "unreadable" });
    }
  });
});

describe("a 401 while a practice request is under way", () => {
  const session = { accountId: ME, handle: "me", sessionToken: TOKEN, expiresAt: "2099-01-01T00:00:00.000Z" };

  it("ours closes the scope before the caller hears it; the other requests end within 10 s", async () => {
    const order: string[] = [];
    let first = true;
    const rootApi = clientOf(() => {
      if (!first) return new Promise<Response>(() => undefined);
      first = false;
      return jsonResponse({ error: "unauthorized" }, 401);
    });
    const scope = openScope({ rootApi, session: session as never, onRejected: () => order.push(`rejected ${scope.state}`) });
    const api = createPracticeApi(scope.api);
    const failure = practiceFailure(await errorOf(api.create(choice)).then((error) => { order.push("caller"); return error; }));
    expect(order).toEqual(["rejected closed", "caller"]);
    expect(failure).toEqual({ kind: "failed" });
  });

  it("a 401 whose body hangs is broken off after 10 s, and signs nobody out", async () => {
    jest.useFakeTimers();
    try {
      const heard: string[] = [];
      const client = clientOf((init) => ({
        ok: false, status: 401, headers: { get: () => null },
        text: () => new Promise<string>((_, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted")))),
      }) as unknown as Response, { onUnauthorized: () => heard.push("ours"), onForeignUnauthorized: () => heard.push("foreign") });
      const ended = errorOf(createPracticeApi(client).create(choice));
      await jest.advanceTimersByTimeAsync(10_000);
      expect(practiceFailure(await ended)).toEqual({ kind: "no_answer" });
      expect(heard).toEqual(["foreign"]);
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});

it("no error text holds a name, an id, a key or a piece of the reply", async () => {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map((method) => jest.spyOn(console, method).mockImplementation(() => undefined));
  const secret = "zzSecretzz";
  const bad = { ...request, id: `treq_${"U".repeat(22)}`, note: secret, promptId: secret };
  const errors = await Promise.all([
    errorOf(createPracticeApi(clientOf(() => jsonResponse(bad))).one(ID)),
    errorOf(createPracticeApi(clientOf(() => jsonResponse(bad, 500))).create(choice)),
    errorOf(createPracticeApi(clientOf(() => jsonResponse(request))).create({ ...choice, language: secret })),
    errorOf(createPracticeApi(clientOf(() => jsonResponse(request))).create({ ...choice, to: secret, promptId: secret, idempotencyKey: secret })),
    errorOf(createPracticeApi(clientOf(() => jsonResponse(request))).one(secret)),
    errorOf(createPracticeCallApi(clientOf(() => jsonResponse({ ...call, id: secret, note: secret }))).get(CALL_ID)),
    errorOf(createPracticeCallApi(clientOf(() => jsonResponse(call))).accept(secret)),
  ]);
  for (const error of errors) expect(textOf(error)).not.toMatch(new RegExp(`${secret}|${"U".repeat(22)}|${ME}|${FRIEND}|${INSTALL_ID}`));
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
});

it("a key in capitals is taken, and nil, max, version 1 and 7 and an empty one are not", () => {
  expect(newRequestKey(() => INSTALL_ID.toUpperCase())).not.toBeNull();
  for (const weak of ["00000000-0000-0000-0000-000000000000", "ffffffff-ffff-ffff-ffff-ffffffffffff", "018f3b1c-7c00-7000-8000-000000000000", ""]) {
    expect(newRequestKey(() => weak)).toBeNull();
  }
  expect(newRequestKey((() => undefined) as unknown as () => string)).toBeNull();
});

it("an accept without a signal has no limit of its own; a cancel has 10 s", async () => {
  jest.useFakeTimers();
  try {
    const never = clientOf(() => new Promise<Response>(() => undefined));
    let accept = "open";
    let cancel = "open";
    void createPracticeCallApi(never).accept(ID).catch(() => (accept = "ended"));
    void createPracticeApi(never).act(ID, "cancel").catch(() => (cancel = "ended"));
    await jest.advanceTimersByTimeAsync(120_000);
    expect([accept, cancel]).toEqual(["open", "ended"]);
  } finally {
    jest.useRealTimers();
  }
});

it("the practice adapters hand the caller's signal to fetch", async () => {
  const seen: (AbortSignal | null | undefined)[] = [];
  const client = clientOf((init) => { seen.push(init.signal); return jsonResponse(call); });
  const { signal } = new AbortController();
  const api = createPracticeCallApi(client);
  await api.accept(ID, signal);
  await api.get(CALL_ID, signal);
  await api.end(CALL_ID, signal);
  expect(seen).toEqual([signal, signal, signal]);
});

it("the friend's adapter still reads, refuses and drops as before for all four actions", async () => {
  const friendCall = { id: CALL_ID, friendshipId: `fshp_${"F".repeat(22)}`, caller: ME, callee: FRIEND, state: "accepted", createdAt: "2026-12-16T12:00:00.000Z", ringExpiresAt: "2026-12-16T12:01:00.000Z" };
  const api = createCallApi(clientOf(() => jsonResponse({ ...friendCall, note: "new" })), { environment: "production" });
  for (const action of ["accept", "decline", "cancel", "end"] as const) {
    await expect(api.act(CALL_ID, action)).resolves.toStrictEqual({ call: friendCall, acceptedByThisSession: undefined });
  }
});
