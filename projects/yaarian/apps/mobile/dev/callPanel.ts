/**
 * T-039 S4.2a: what the test screen offers beside the app's own call screen. The call itself is the app's controller;
 * this only says whether Call may be offered (the server's word) and how long the present call has been connected.
 */
import { CallConsentState, type Friendship } from "@yaarian/shared";

import type { ApiClient } from "../src/api/client";
import { PATHS } from "../src/api/endpoints";
import { ApiError } from "../src/api/errors";
import type { CallRuntime } from "../src/calls/callRuntime";
import { startCallHandler } from "../src/calls/callScope";

export interface CallPanelView {
  canCall: boolean;
  calledBefore: boolean;
  /** The server no longer allows calls between these two phones (a block, for one). */
  refused: boolean;
  /** Null unless connected. */
  seconds: number | null;
  heard: boolean;
  /** F-T-039-1266: heard early in a long call; the reader also needs a tap in its last minute. */
  askAgain: boolean;
  /** F-T-039-1142: not yet known whether both may call; "long" when that lasts. Null when it is known. */
  checking: "yes" | "long" | null;
  /** F-T-039-1123: the last call ended with a connection error. */
  lost: boolean;
}

/** A request has no time limit of its own: one that has not come back by then is cancelled. */
const READ_LIMIT_MS = 15_000;
const LONG_MS = 10_000;
/** From minute four the hear button comes back for a five-minute call. */
const ASK_AGAIN_SECONDS = 240;

export interface CallPanelOptions {
  api: Pick<ApiClient, "send">;
  runtime: CallRuntime;
  /** Null until pairing is ready. */
  friendship: Friendship | null;
  now?: () => number;
  pollMs?: number;
}

export function createCallPanel({ api, runtime, friendship, now = Date.now, pollMs = 3_000 }: CallPanelOptions) {
  const { controller } = runtime;
  const listeners = new Set<() => void>();
  let consent: CallConsentState | null = null;
  let refused = false;
  let calledBefore = false;
  /** Reads are numbered as they start; an answer that started before the newest knowledge is ignored. */
  let asked = 0;
  let known = 0;
  let lastPhase = "idle";
  /** The call that is or was last connected. */
  let connected: { callId: string | null; at: number; heardAt: number | null } | null = null;
  let view: CallPanelView = { canCall: false, calledBefore, refused, seconds: null, heard: false, askAgain: false, checking: null, lost: false };
  /** F-T-039-1141: blocks on their way; a block counts from the tap. */
  let blocking = 0;
  const since = (at: number) => Math.floor((now() - at) / 1_000);
  /** What is known is thrown away, and with it the answer of every read that has already begun. */
  const forget = () => {
    consent = null;
    known = asked;
  };
  let lost = false;
  let unknownSince: number | null = null;
  let reading = false;
  let again = false;

  const handler = () => (friendship === null ? undefined : startCallHandler(runtime, friendship, true, consent));

  const update = () => {
    const call = controller.snapshot();
    if (call.phase !== "idle") calledBefore = true;
    const before = lastPhase;
    lastPhase = call.phase;
    // F-T-039-1141: a call that ends may have changed who may call (a block): ask again before Call is offered.
    if (call.phase !== before && (call.phase === "ended" || call.phase === "idle")) {
      forget();
      if (call.endedReason === "blocked") refused = true;
      void refresh(true);
    }
    const unknown = friendship !== null && !refused && consent === null;
    unknownSince = unknown ? (unknownSince ?? now()) : null;
    // F-T-039-1122: "connected" alone is this phone's own microphone; the other person counts from being in the room.
    const present = call.connected && call.peerAbsence === null;
    if (present && (connected === null || connected.callId !== call.callId)) connected ={ callId: call.callId, at: now(), heardAt: null };
    const shown = present ? connected : null;
    const seconds = shown === null ? null : since(shown.at);
    const heardAt = shown?.heardAt ?? null;
    if (call.phase === "ended") lost = call.endedReason === "connection_error";
    else if (call.phase !== "idle") lost = false;
    // F-T-039-1121: a ring that ran out stays "ended" with no call screen, so no Close; a new call clears it.
    const free = call.phase === "idle" || (call.phase === "ended" && !call.overlay);
    const next: CallPanelView = {
      canCall: free && blocking === 0 && handler() !== undefined,
      calledBefore,
      refused,
      seconds,
      heard: heardAt !== null,
      askAgain: heardAt !== null && heardAt < ASK_AGAIN_SECONDS && seconds! >= ASK_AGAIN_SECONDS,
      checking: unknownSince === null ? null : now() - unknownSince >= LONG_MS ? "long" : "yes",
      lost,
    };
    if (Object.entries(next).every(([key, value]) => view[key as keyof CallPanelView] === value)) return;
    view = next;
    for (const listener of listeners) listener();
  };

  /** A failed read keeps what was known; only the server's own refusal takes the button away for good. */
  const readConsent = async () => {
    if (friendship === null) return;
    const mine = ++asked;
    let answer: CallConsentState | null = null;
    // F-T-039-1144: `getCallConsent` takes no signal, so the same request is sent here, and can be cancelled.
    const cancel = new AbortController();
    const limit = setTimeout(() => cancel.abort(), READ_LIMIT_MS);
    try {
      answer = await api.send({ method: "GET", path: PATHS.callConsent(friendship.id), response: CallConsentState, signal: cancel.signal });
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "not_found") return;
    } finally {
      clearTimeout(limit);
    }
    if (mine <= known) return;
    known = mine;
    consent = answer;
    refused = answer?.mutual !== true;
    update();
  };

  /** Never two reads at once. `newer`: what a read already under way will say is old, so one more follows it. */
  const refresh = async (newer = false) => {
    if (reading) {
      again ||= newer;
      return;
    }
    reading = true;
    do {
      again = false;
      await readConsent();
    } while (again);
    reading = false;
  };

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => view,
    call: () => handler()?.(),
    heard: () => {
      if (connected !== null) connected = { ...connected, heardAt: since(connected.at) };
      update();
    },
    /** Returns the stop. */
    start: (): (() => void) => {
      const blockPeer = controller.blockPeer;
      // F-T-039-1141: no Call while a block is on its way; after it, ask the server anew, whatever became of it.
      const counted: typeof blockPeer = async (peerId) => {
        blocking += 1;
        forget();
        update();
        const result = await blockPeer.call(controller, peerId);
        blocking -= 1;
        forget();
        if (result === "ok") refused = true;
        void refresh(true);
        update();
        return result;
      };
      controller.blockPeer = counted;
      const unsubscribe = controller.subscribe(update);
      const clock = setInterval(update, 1_000);
      const poll = setInterval(() => void refresh(), pollMs);
      void refresh();
      update();
      return () => {
        unsubscribe();
        clearInterval(clock);
        clearInterval(poll);
        if (controller.blockPeer === counted) controller.blockPeer = blockPeer;
      };
    },
  };
}
