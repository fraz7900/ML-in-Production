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
export type PairingStop = "ambiguous" | "timeout" | "microphone_denied" | "signed_out" | "cancelled";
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
  const { api, me, signal, pollMs = POLL_MS, stepLimitMs = STEP_LIMIT_MS } = options;
  let step: PairingStep = "profile";

  /** Runs `read` until it has an answer. A failed round is tried again: the next one reads the state afresh. */
  const until = async <T>(next: PairingStep, read: () => Promise<T | undefined>): Promise<T> => {
    step = next;
    options.onStep?.(next);
    const end = Date.now() + stepLimitMs;
    for (;;) {
      if (signal?.aborted === true) throw new Stopped("cancelled");
      try {
        const answer = await within(read(), end - Date.now());
        if (answer !== undefined) return answer;
      } catch (error) {
        if (error instanceof Stopped) throw error;
        if (error instanceof ApiError && error.code === "unauthorized") throw new Stopped("signed_out");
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
      const friend = theOnly((await api.listFriends()).items);
      if (friend !== undefined) return friend.friend;
      // A request already under way names the other phone too.
      const asked = (await pending()).map((item) => (item.from === me ? item.to : item.from));
      const found = (await api.discover(filter)).items.map((card) => card.accountId);
      return theOnly([...new Set([...asked, ...found])]);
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
    if ((await options.requestMicrophone()) !== "granted") throw new Stopped("microphone_denied");
    return { ok: true, friendship };
  } catch (error) {
    if (error instanceof Stopped) return { ok: false, step, reason: error.reason };
    throw error;
  }
}
