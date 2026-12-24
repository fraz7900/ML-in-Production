/**
 * T-039 S4.1: from two signed-in test phones to "friends who may call each other", only through `ApiClient`.
 * Every step reads what the server holds before it acts and reads it again until it is done, so a lost reply or event,
 * an app that was closed, and both phones acting at once need nothing remembered here.
 */
import type { AccountId, FriendRequest, Friendship } from "@yaarian/shared";

import type { ApiClient } from "../src/api/client";
import { ApiError } from "../src/api/errors";

export type PairingApi = Pick<
  ApiClient,
  | "getCatalog" | "saveMyProfile" | "discover" | "listFriends" | "listFriendRequests" | "sendFriendRequest" | "actOnFriendRequest"
  | "listMessages" | "sendMessage" | "getCallConsent" | "setCallConsent"
>;
export type PairingStep = "profile" | "search" | "friends" | "message" | "consent" | "microphone";
export type PairingStop = "ambiguous" | "timeout" | "microphone_denied" | "signed_out" | "cancelled" | "refused" | "not_found";
export type PairingResult = { ok: true; friendship: Friendship } | { ok: false; step: PairingStep; reason: PairingStop };

export interface PairingOptions {
  api: PairingApi;
  me: AccountId;
  requestMicrophone: () => Promise<"granted" | "denied">;
  onStep?: (step: PairingStep) => void;
  /** At 3 s the search stays below the server's 30 a minute. */
  pollMs?: number;
  /** Per step: long enough for a person to pick up the second phone and tap Start. */
  stepLimitMs?: number;
  signal?: AbortSignal;
}

const POLL_MS = 3_000;
const STEP_LIMIT_MS = 300_000;
const ROUND_LIMIT_MS = 10_000;

class Stopped extends Error {
  constructor(readonly reason: PairingStop) {
    super(reason);
  }
}

/** Exactly one other account: with more, the phone cannot know which one is the other test phone. */
function theOnly<T>(items: readonly T[]): T | undefined {
  if (items.length > 1) throw new Stopped("ambiguous");
  return items[0];
}

function within<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Stopped("timeout")), ms);
    work.then(resolve, reject).finally(() => clearTimeout(timer));
  });
}

export async function pairPhones(options: PairingOptions): Promise<PairingResult> {
  const { me, signal, pollMs = POLL_MS, stepLimitMs = STEP_LIMIT_MS } = options;
  let step: PairingStep = "profile";
  let end = 0; // of the present step
  let over = false;
  let round = 0;

  /** F-T-039-1084: before and after every call, so that nothing new is sent after a stop, a time limit or leaving. */
  const check = () => {
    if (signal?.aborted === true) throw new Stopped("cancelled");
    if (over || Date.now() >= end) throw new Stopped("timeout");
  };
  const api = new Proxy(options.api, {
    get: (target, name) => {
      const call = Reflect.get(target, name) as (...args: unknown[]) => Promise<unknown>;
      return async (...args: unknown[]) => {
        check();
        const mine = round;
        const answer = await call.apply(target, args);
        check();
        if (mine !== round) throw new Stopped("timeout"); // its round was given up
        return answer;
      };
    },
  });

  /** Runs `read` until it has an answer. A failed round is tried again: the next one reads the state afresh. */
  const until = async <T>(next: PairingStep, read: () => Promise<T | undefined>): Promise<T> => {
    step = next;
    options.onStep?.(next);
    end = Date.now() + stepLimitMs;
    let refusals = 0;
    for (;;) {
      if (signal?.aborted === true) throw new Stopped("cancelled");
      try {
        // F-T-039-1062: a request has no time limit of its own, and a lost reply must not hold the whole step.
        const answer = await within(read(), Math.min(ROUND_LIMIT_MS, end - Date.now()));
        if (answer !== undefined) return answer;
        refusals = 0;
      } catch (error) {
        // A refusal twice in a row will not get better; a single one can be the two phones crossing each other.
        // F-T-039-1263: "in a row" is meant, so every other error starts the count anew.
        const refusal = error instanceof ApiError && [403, 404, 409].includes(error.status) && error.code !== "not_warmed_up" ? error : null;
        refusals = refusal === null ? 0 : refusals + 1;
        if (refusal !== null && refusals === 2) throw new Stopped(refusal.status === 404 ? "not_found" : "refused");
        if (error instanceof Stopped && (error.reason !== "timeout" || Date.now() >= end)) throw error;
        if (error instanceof ApiError && error.code === "unauthorized") throw new Stopped("signed_out");
      } finally {
        round += 1;
      }
      if (Date.now() >= end) throw new Stopped("timeout");
      await new Promise((resolve) => setTimeout(resolve, pollMs));
    }
  };

  const pending = async (): Promise<FriendRequest[]> => (await api.listFriendRequests()).items.filter((item) => item.status === "pending");

  try {
    // Both phones read the same catalogue, so both take the same first entries.
    const filter = await until("profile", async () => {
      const { interests, languages } = await api.getCatalog();
      const chosen = { interests: interests.slice(0, 1), languages: languages.slice(0, 1) };
      await api.saveMyProfile(chosen);
      return chosen;
    });

    const peer = await until("search", async () => {
      // F-T-039-1082: one other account over friends, requests under way and the search together, also on a new start.
      const friends = (await api.listFriends()).items.map((item) => item.friend);
      const asked = (await pending()).map((item) => (item.from === me ? item.to : item.from));
      const found = (await api.discover(filter)).items.map((card) => card.accountId);
      return theOnly([...new Set([...friends, ...asked, ...found])]);
    });

    const friendship = await until("friends", async () => {
      const friend = (await api.listFriends()).items.find((item) => item.friend === peer);
      if (friend !== undefined) return friend;
      const requests = await pending();
      const incoming = requests.find((item) => item.from === peer);
      if (incoming !== undefined) await api.actOnFriendRequest({ requestId: incoming.id, action: "accept" });
      // Only the lower id asks, so two requests never cross.
      else if (me < peer && !requests.some((item) => item.to === peer)) await api.sendFriendRequest({ to: peer, introPromptId: "hi_connect" });
      return undefined;
    });

    const friendshipId = friendship.id;
    await until("message", async () => {
      if ((await api.getCallConsent(friendshipId)).warmedUp) return true;
      const sent = (await api.listMessages(friendshipId)).items.some((message) => message.from === me);
      if (!sent) await api.sendMessage({ friendshipId, text: "Hi" });
      return undefined;
    });

    await until("consent", async () => {
      const consent = await api.getCallConsent(friendshipId);
      if (consent.mutual) return true;
      if (!consent.mine) await api.setCallConsent({ friendshipId, enabled: true });
      return undefined;
    });

    step = "microphone";
    options.onStep?.(step);
    // F-T-039-1083: the question has a limit; an answer after it is ignored.
    end = Date.now() + stepLimitMs;
    const answer = await within(options.requestMicrophone(), stepLimitMs);
    check();
    if (answer !== "granted") throw new Stopped("microphone_denied");
    return { ok: true, friendship };
  } catch (error) {
    if (error instanceof Stopped) return { ok: false, step, reason: error.reason };
    throw error;
  } finally {
    over = true;
  }
}
