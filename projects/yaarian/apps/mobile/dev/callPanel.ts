/**
 * T-039 S4.2a: what the test screen offers beside the app's own call screen. The call itself is the app's controller;
 * this only says whether Call may be offered (the server's word) and how long the present call has been connected.
 */
import type { CallConsentState, Friendship } from "@yaarian/shared";

import type { ApiClient } from "../src/api/client";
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
}

export interface CallPanelOptions {
  api: Pick<ApiClient, "getCallConsent">;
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
  let connected: { gen: number; at: number; heard: boolean } | null = null;
  let view: CallPanelView = { canCall: false, calledBefore, refused, seconds: null, heard: false };

  const handler = () => (friendship === null ? undefined : startCallHandler(runtime, friendship, true, consent));

  const update = () => {
    const call = controller.snapshot();
    if (call.phase !== "idle") calledBefore = true;
    const before = lastPhase;
    lastPhase = call.phase;
    // F-T-039-1141: a call that ends may have changed who may call (a block): ask again before Call is offered.
    if (call.phase !== before && (call.phase === "ended" || call.phase === "idle")) {
      consent = null;
      known = asked;
      if (call.endedReason === "blocked") refused = true;
      void readConsent();
    }
    if (call.connected && connected?.gen !== call.gen) connected = { gen: call.gen, at: now(), heard: false };
    const shown = call.connected ? connected : null;
    const next: CallPanelView = {
      canCall: call.phase === "idle" && handler() !== undefined,
      calledBefore,
      refused,
      seconds: shown === null ? null : Math.floor((now() - shown.at) / 1_000),
      heard: shown?.heard ?? false,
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
    try {
      answer = await api.getCallConsent(friendship.id);
    } catch (error) {
      if (!(error instanceof ApiError) || error.code !== "not_found") return;
    }
    if (mine <= known) return;
    known = mine;
    consent = answer;
    refused = answer?.mutual !== true;
    update();
  };

  return {
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    getSnapshot: () => view,
    call: () => handler()?.(),
    heard: () => {
      if (connected !== null) connected = { ...connected, heard: true };
      update();
    },
    /** Returns the stop. */
    start: (): (() => void) => {
      const unsubscribe = controller.subscribe(update);
      const clock = setInterval(update, 1_000);
      const poll = setInterval(() => void readConsent(), pollMs);
      void readConsent();
      update();
      return () => {
        unsubscribe();
        clearInterval(clock);
        clearInterval(poll);
      };
    },
  };
}
