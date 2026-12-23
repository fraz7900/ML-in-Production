/** T-039 S4.1: `dev/pairing.ts` against a small in-memory server that keeps the product rules the steps rely on. */
import type { AccountId, FriendRequest, Friendship, FriendshipId } from "@yaarian/shared";

import { pairPhones, type PairingApi, type PairingOptions } from "../dev/pairing";
import { ApiError } from "../src/api/errors";

const A = "acct_AAAAAAAAAAAAAAAAAAAAAA" as AccountId;
const B = "acct_BBBBBBBBBBBBBBBBBBBBBB" as AccountId;
const C = "acct_CCCCCCCCCCCCCCCCCCCCCC" as AccountId;

function server() {
  const profiles = new Set<AccountId>();
  const requests: FriendRequest[] = [];
  const friends: { pair: AccountId[]; id: FriendshipId }[] = [];
  const messages: { from: AccountId }[] = [];
  const consent = new Set<AccountId>();
  const writes: string[] = [];
  const warm = () => new Set(messages.map((message) => message.from)).size >= 2;
  const mutual = () => consent.size >= 2;

  /** The API as one signed-in phone sees it. */
  const api = (me: AccountId): PairingApi => {
    const state = () => ({ friendshipId: "f" as FriendshipId, mine: consent.has(me), mutual: mutual(), warmedUp: warm() });
    const written = (name: string) => void writes.push(`${name} ${me === A ? "A" : "B"}`);
    const friendship = (other: AccountId, id: FriendshipId) => ({ id, friend: other, friendHandle: "x", since: "" }) as Friendship;
    return {
      getCatalog: async () => ({ interests: ["chess", "music"], languages: ["ur", "en"] }) as never,
      saveMyProfile: async () => {
        profiles.add(me);
        return {} as never;
      },
      discover: async () => ({ items: [...profiles].filter((id) => id !== me).map((accountId) => ({ accountId })), nextCursor: null }) as never,
      listFriends: async () => ({ items: friends.filter((f) => f.pair.includes(me)).map((f) => friendship(f.pair.find((id) => id !== me)!, f.id)) }),
      listFriendRequests: async () => ({ items: requests.filter((r) => r.from === me || r.to === me) }),
      sendFriendRequest: async (input) => {
        written("request");
        const request = { id: `r${requests.length}`, from: me, to: (input as { to: AccountId }).to, status: "pending" } as FriendRequest;
        requests.push(request);
        return request;
      },
      actOnFriendRequest: async (input) => {
        written("accept");
        const index = requests.findIndex((r) => r.id === (input as { requestId: string }).requestId);
        requests[index] = { ...requests[index]!, status: "accepted" };
        friends.push({ pair: [requests[index]!.from, me], id: "f" as FriendshipId });
        return requests[index]!;
      },
      listMessages: async () => ({ items: messages as never }),
      sendMessage: async () => {
        written("message");
        messages.push({ from: me });
        return {} as never;
      },
      getCallConsent: async () => state(),
      setCallConsent: async () => {
        written("consent");
        if (!warm()) throw new ApiError("not_warmed_up" as never, 403);
        consent.add(me);
        return state();
      },
    };
  };
  return { api, profiles, writes, consent };
}

const granted = async () => "granted" as const;
const run = (api: PairingApi, me: AccountId, extra: Partial<PairingOptions> = {}) =>
  pairPhones({ api, me, requestMicrophone: granted, pollMs: 2, stepLimitMs: 400, ...extra });
const later = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const ONCE_EACH = ["accept B", "consent A", "consent B", "message A", "message B", "request A"];

test("both phones at the same moment end as friends with mutual consent, each write once", async () => {
  const s = server();
  const results = await Promise.all([run(s.api(A), A), run(s.api(B), B)]);
  expect(results.map((result) => result.ok)).toEqual([true, true]);
  expect([...s.writes].sort()).toEqual(ONCE_EACH);
});

test("the other phone starting later is waited for", async () => {
  const s = server();
  const results = await Promise.all([run(s.api(A), A), later(60).then(() => run(s.api(B), B))]);
  expect(results.map((result) => result.ok)).toEqual([true, true]);
});

test.each([
  "getCatalog", "saveMyProfile", "listFriends", "discover", "listFriendRequests", "sendFriendRequest",
  "actOnFriendRequest", "getCallConsent", "listMessages", "sendMessage", "setCallConsent",
] as const)("a lost reply to %s stops nothing", async (name) => {
  const s = server();
  const lost = new Set<AccountId>();
  const losing = (me: AccountId): PairingApi => {
    const real = s.api(me);
    const call = real[name] as (input?: unknown) => Promise<unknown>;
    return {
      ...real,
      // The server does it; the first answer to each phone never arrives.
      [name]: async (input?: unknown) => {
        const answer = await call(input);
        if (lost.has(me)) return answer;
        lost.add(me);
        throw new ApiError("network", 0);
      },
    };
  };
  const results = await Promise.all([run(losing(A), A), run(losing(B), B)]);
  expect(results.map((result) => result.ok)).toEqual([true, true]);
});

test("a consent refused because the friendship is not warmed up yet is asked again", async () => {
  const s = server();
  const early = (me: AccountId): PairingApi => {
    const real = s.api(me);
    let refused = false;
    return {
      ...real,
      setCallConsent: async (input) => {
        if (refused) return real.setCallConsent(input);
        refused = true;
        throw new ApiError("not_warmed_up" as never, 403);
      },
    };
  };
  const results = await Promise.all([run(early(A), A), run(early(B), B)]);
  expect(results.map((result) => result.ok)).toEqual([true, true]);
});

test("two other accounts: it stops and writes nothing to either", async () => {
  const s = server();
  s.profiles.add(B).add(C);
  expect(await run(s.api(A), A)).toEqual({ ok: false, step: "search", reason: "ambiguous" });
  expect(s.writes).toEqual([]);
});

test("a denied microphone is the last step's stop", async () => {
  const s = server();
  const [a] = await Promise.all([run(s.api(A), A, { requestMicrophone: async () => "denied" }), run(s.api(B), B)]);
  expect(a).toEqual({ ok: false, step: "microphone", reason: "microphone_denied" });
});

test("signed out in the middle: it stops at once", async () => {
  const s = server();
  const api = { ...s.api(A), discover: async () => Promise.reject(new ApiError("unauthorized", 401)) };
  expect(await run(api, A)).toEqual({ ok: false, step: "search", reason: "signed_out" });
});

test("nobody else, and an answer that never comes, both end at the step's limit", async () => {
  const s = server();
  expect(await run(s.api(A), A, { stepLimitMs: 30 })).toEqual({ ok: false, step: "search", reason: "timeout" });
  const hanging = { ...s.api(A), getCatalog: () => new Promise<never>(() => undefined) };
  expect(await run(hanging, A, { stepLimitMs: 30 })).toEqual({ ok: false, step: "profile", reason: "timeout" });
});

test("F-T-039-1082: opened again with one friend and a third matching account, it is not one other any more", async () => {
  const s = server();
  await Promise.all([run(s.api(A), A), run(s.api(B), B)]);
  s.profiles.add(C);
  expect(await run(s.api(A), A)).toMatchObject({ ok: false, reason: "ambiguous" });
});

test("F-T-039-1083: a microphone question that never returns has the step's limit", async () => {
  const s = server();
  await Promise.all([run(s.api(A), A), run(s.api(B), B)]);
  const result = await run(s.api(A), A, { stepLimitMs: 30, requestMicrophone: () => new Promise(() => undefined) });
  expect(result).toMatchObject({ ok: false, step: "microphone", reason: "timeout" });
});

test.each(["timeout", "cancelled"] as const)("F-T-039-1084: after %s, a late answer leads to no write", async (reason) => {
  const s = server();
  await Promise.all([run(s.api(A), A), run(s.api(B), B)]);
  const api = s.api(A);
  s.consent.delete(A);
  const warmed = await api.getCallConsent("f" as FriendshipId);
  const leaving = new AbortController();
  let release!: () => void;
  jest.spyOn(api, "getCallConsent").mockResolvedValueOnce(warmed).mockImplementationOnce(() => {
    if (reason === "cancelled") leaving.abort();
    return new Promise((resolve) => (release = () => resolve(warmed)));
  });
  const write = jest.spyOn(api, "setCallConsent");
  const running = run(api, A, { stepLimitMs: 30, signal: leaving.signal });
  if (reason === "cancelled") await later(5).then(() => release());
  expect(await running).toMatchObject({ ok: false, step: "consent", reason });
  if (reason === "timeout") release();
  await later(5);
  expect(write).not.toHaveBeenCalled();
});

test("F-T-039-1062: a reply that never comes costs one round of 10 s, and its late answer writes nothing", async () => {
  jest.useFakeTimers();
  const api = server().api(A);
  const catalog = await api.getCatalog();
  let release!: () => void;
  jest.spyOn(api, "getCatalog").mockImplementationOnce(() => new Promise((resolve) => (release = () => resolve(catalog))));
  const saved = jest.spyOn(api, "saveMyProfile");
  const leaving = new AbortController();
  const running = pairPhones({ api, me: A, requestMicrophone: granted, signal: leaving.signal });
  await jest.advanceTimersByTimeAsync(11_000);
  release();
  await jest.advanceTimersByTimeAsync(0);
  expect(saved).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(3_000);
  expect(saved).toHaveBeenCalledTimes(1);
  leaving.abort();
  await jest.advanceTimersByTimeAsync(3_000);
  expect(await running).toMatchObject({ step: "search", reason: "cancelled" });
  jest.useRealTimers();
});

test.each([
  ["suspended", 403, "refused"],
  ["not_found", 404, "not_found"],
  ["conflict", 409, "refused"],
] as const)("a refusal that stays (%s) stops at the second round with its own reason", async (code, status, reason) => {
  const api = server().api(A);
  const saved = jest.spyOn(api, "saveMyProfile").mockRejectedValue(new ApiError(code as never, status));
  expect(await run(api, A)).toMatchObject({ ok: false, step: "profile", reason });
  expect(saved).toHaveBeenCalledTimes(2);
});

test("one refusal between the two phones is tried again", async () => {
  const s = server();
  const api = s.api(A);
  jest.spyOn(api, "saveMyProfile").mockRejectedValueOnce(new ApiError("conflict" as never, 409));
  const results = await Promise.all([run(api, A), run(s.api(B), B)]);
  expect(results.map((result) => result.ok)).toEqual([true, true]);
});

test("F-T-039-1064: the search asks every 3 s with the catalogue's first entries, and one message is sent once", async () => {
  jest.useFakeTimers();
  const s = server();
  const api = s.api(A);
  const search = jest.spyOn(api, "discover");
  const alone = pairPhones({ api, me: A, requestMicrophone: granted });
  await jest.advanceTimersByTimeAsync(59_000);
  expect(search.mock.calls.length).toBeLessThanOrEqual(20); // the server allows 30 a minute
  expect(search).toHaveBeenCalledWith({ interests: ["chess"], languages: ["ur"] });
  const other = s.api(B);
  jest.spyOn(other, "sendMessage").mockRejectedValue(new ApiError("network", 0)); // so the friendship never warms up
  const second = pairPhones({ api: other, me: B, requestMicrophone: granted });
  await jest.advanceTimersByTimeAsync(60_000);
  expect(s.writes.filter((write) => write === "message A")).toHaveLength(1);
  await jest.advanceTimersByTimeAsync(400_000);
  await Promise.all([alone, second]);
  jest.useRealTimers();
});

test("F-T-039-1263: a lost reply between two refusals starts the count anew", async () => {
  const api = server().api(A);
  const refused = new ApiError("conflict" as never, 409);
  const saved = jest.spyOn(api, "saveMyProfile").mockRejectedValueOnce(refused).mockRejectedValueOnce(new ApiError("network", 0)).mockRejectedValueOnce(refused);
  expect(await run(api, A, { stepLimitMs: 60 })).toMatchObject({ step: "search", reason: "timeout" });
  expect(saved.mock.calls.length).toBeGreaterThanOrEqual(4);
});

test("F-T-039-1263, 1365: an ordinary answer between two refusals starts the count anew", async () => {
  const api = server().api(A);
  const refused = new ApiError("conflict" as never, 409);
  jest.spyOn(api, "discover").mockRejectedValueOnce(refused).mockResolvedValueOnce({ items: [], nextCursor: null } as never).mockRejectedValueOnce(refused);
  expect(await run(api, A, { stepLimitMs: 60 })).toMatchObject({ step: "search", reason: "timeout" });
});

test("closed in the middle and opened again: it goes on from what the server holds", async () => {
  const s = server();
  const closing = new AbortController();
  const b = run(s.api(B), B);
  const first = await run(s.api(A), A, { signal: closing.signal, onStep: (step) => void (step === "message" && closing.abort()) });
  expect(first).toMatchObject({ ok: false, reason: "cancelled" });
  const again = await run(s.api(A), A);
  expect([again.ok, (await b).ok]).toEqual([true, true]);
  expect([...s.writes].sort()).toEqual(ONCE_EACH);
});
