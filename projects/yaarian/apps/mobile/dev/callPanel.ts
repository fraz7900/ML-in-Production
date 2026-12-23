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
import type { SafetyOutbox } from "../src/viewmodel/safetyOutbox";
import { blockAnswered, blockSent, type CallMemory, consentAnswered, memoryFor, quietly } from "./callMemory";

export interface CallPanelView {
  canCall: boolean;
  calledBefore: boolean;
  /** The server no longer allows calls between these two phones (a block, for one). */
  refused: boolean;
  /** F-T-039-1383, 1364: what is known of a Block: on its way, without an answer, or not arrived. */
  block: "sending" | "unknown" | "missed" | null;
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

/** `free`: no call is on. `callable`: the app's own rule would start one now. */
export function offerOf(
  { block, blocking }: Pick<CallMemory, "block" | "blocking">,
  refusedByServer: boolean,
  free: boolean,
  callable: boolean,
): Pick<CallPanelView, "canCall" | "refused" | "block"> {
  const refused = refusedByServer || block === "confirmed";
  const told = blocking > 0 ? "sending" : block === "failed" ? "unknown" : block === "missed" ? "missed" : null;
  const shown = refused ? null : told;
  return { refused, block: shown, canCall: free && callable && !refused && (shown === null || shown === "missed") };
}

export interface CallPanelOptions {
  api: Pick<ApiClient, "send">;
  runtime: CallRuntime;
  /** Null until pairing is ready. */
  friendship: Friendship | null;
  /** The session's safety box: it hears of a Block that the server accepted late. */
  outbox?: Pick<SafetyOutbox, "onSent"> | null;
  now?: () => number;
  pollMs?: number;
}

export function createCallPanel({ api, runtime, friendship, outbox = null, now = Date.now, pollMs = 3_000 }: CallPanelOptions) {
  const { controller } = runtime;
  const memory = memoryFor(runtime, outbox);
  const listeners = new Set<() => void>();
  let consent: CallConsentState | null = null;
  let refused = false;
  /** Reads are numbered as they start; an answer that started before the newest knowledge is ignored. */
  let asked = 0;
  let known = 0;
  let lastPhase = "idle";
  let view: CallPanelView = { canCall: false, calledBefore: memory.calledBefore, refused, block: null, seconds: null, heard: false, askAgain: false, checking: null, lost: memory.lost };
  const since = (at: number) => Math.floor((now() - at) / 1_000);
  /** What is known is thrown away, and with it the answer of every read that has already begun. */
  const forget = () => {
    consent = null;
    known = asked;
  };
  let unknownSince: number | null = null;
  let reading = false;
  let again = false;
  /** A screen that is gone starts nothing more, and its read is cancelled. */
  let stopped = false;
  let cancel: AbortController | null = null;

  const handler = () => (friendship === null ? undefined : startCallHandler(runtime, friendship, true, consent));

  const update = () => {
    if (stopped) return;
    const call = controller.snapshot();
    if (call.phase !== "idle") memory.calledBefore = true;
    const before = lastPhase;
    lastPhase = call.phase;
    // F-T-039-1141: a call that ends may have changed who may call (a block): ask again before Call is offered.
    if (call.phase !== before && (call.phase === "ended" || call.phase === "idle")) {
      forget();
      void refresh(true);
    }
    // With a new call, what was not known of an earlier Block is past.
    const started = call.phase !== before && (call.phase === "outgoingStarting" || call.phase === "incomingRinging");
    if (started && memory.block !== "confirmed") memory.block = "none";
    // F-T-039-1122: "connected" alone is this phone's own microphone; the other person counts from being in the room.
    const present = call.connected && call.peerAbsence === null;
    if (present && (memory.connected === null || memory.connected.callId !== call.callId)) memory.connected = { callId: call.callId, at: now(), heardAt: null };
    const shown = present ? memory.connected : null;
    const seconds = shown === null ? null : since(shown.at);
    const heardAt = shown?.heardAt ?? null;
    if (call.phase === "ended") memory.lost = call.endedReason === "connection_error";
    else if (call.phase !== "idle") memory.lost = false;
    // F-T-039-1121: a ring that ran out stays "ended" with no call screen, so no Close; a new call clears it.
    const free = call.phase === "idle" || (call.phase === "ended" && !call.overlay);
    const offer = offerOf(memory, refused, free, handler() !== undefined);
    const unknown = friendship !== null && !offer.refused && consent === null;
    unknownSince = unknown ? (unknownSince ?? now()) : null;
    const next: CallPanelView = {
      ...offer,
      calledBefore: memory.calledBefore,
      seconds,
      heard: heardAt !== null,
      askAgain: heardAt !== null && heardAt < ASK_AGAIN_SECONDS && seconds! >= ASK_AGAIN_SECONDS,
      checking: unknownSince === null ? null : now() - unknownSince >= LONG_MS ? "long" : "yes",
      lost: memory.lost,
    };
    if (Object.entries(next).every(([key, value]) => view[key as keyof CallPanelView] === value)) return;
    view = next;
    for (const listener of listeners) listener();
  };
  const watch = () => quietly(update);

  /** A failed read keeps what was known; only the server's own refusal takes the button away for good. */
  const readConsent = async () => {
    if (friendship === null) return;
    const mine = ++asked;
    let answer: CallConsentState | null = null;
    // F-T-039-1144: `getCallConsent` takes no signal, so the same request is sent here, and can be cancelled.
    const abort = new AbortController();
    cancel = abort;
    const limit = setTimeout(() => abort.abort(), READ_LIMIT_MS);
    try {
      answer = await api.send({ method: "GET", path: PATHS.callConsent(friendship.id), response: CallConsentState, signal: abort.signal });
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "not_found") return;
    } finally {
      clearTimeout(limit);
    }
    if (stopped || mine <= known) return;
    known = mine;
    consent = answer;
    refused = answer?.mutual !== true;
    consentAnswered(memory, !refused);
    watch();
  };

  /** Never two reads at once. `newer`: what a read already under way will say is old, so one more follows it. */
  const refresh = async (newer = false) => {
    if (stopped) return;
    if (reading) {
      again ||= newer;
      return;
    }
    reading = true;
    do {
      again = false;
      await readConsent();
    } while (again && !stopped);
    reading = false;
  };

  const moved = () => {
    forget();
    void refresh(true);
    watch();
  };

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => view,
    call: () => {
      watch();
      if (view.canCall) handler()?.();
    },
    heard: () => {
      const call = memory.connected;
      if (call !== null) memory.connected = { ...call, heardAt: since(call.at) };
      watch();
    },
    /** Returns the stop. */
    start: (): (() => void) => {
      stopped = false;
      const blockPeer = controller.blockPeer;
      // F-T-039-1382: the tap reaches the controller first; it is counted in the same turn, so no Call comes between.
      const counted: typeof blockPeer = async (peerId) => {
        const sending = blockPeer.call(controller, peerId).catch(() => "failed" as const);
        blockSent(memory);
        const result = await sending;
        blockAnswered(memory, result === "ok");
        return result;
      };
      controller.blockPeer = counted;
      memory.moved.add(moved);
      const unsubscribe = controller.subscribe(watch);
      const clock = setInterval(watch, 1_000);
      const poll = setInterval(() => void refresh(), pollMs);
      void refresh(true);
      watch();
      return () => {
        stopped = true;
        cancel?.abort();
        memory.moved.delete(moved);
        unsubscribe();
        clearInterval(clock);
        clearInterval(poll);
        if (controller.blockPeer === counted) controller.blockPeer = blockPeer;
      };
    },
  };
}
