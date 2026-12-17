import type { AccountId, FriendshipId } from "@yaarian/shared";
import { useEffect, useMemo, useSyncExternalStore } from "react";

import type { ApiClient } from "../api/client";
import { CallEngine, INITIAL_ACTIVE, isAmbiguousFailure, type ActiveCallState, type MediaStatus } from "../calls/callEngine";
import { createCallMedia } from "../calls/liveKitRoom";
import type { EventBus } from "../events/bus";
import type { SocketStatus } from "../events/eventSocket";
import type { CallPhase } from "../viewmodel/callState";

export { INITIAL_ACTIVE, isAmbiguousFailure };
export type { ActiveCallState, MediaStatus };

export interface CallController {
  phase: CallPhase;
  active: ActiveCallState;
  /** The last call error as friendly text (start, accept, hang-up). */
  error: string | null;
  start: (friendshipId: FriendshipId) => void;
  accept: () => void;
  /** Decline, cancel and end all leave the call: media stops locally first, then the server is told. */
  leave: () => void;
  /** Call before sending a block request: capture stops now, whatever the request does. */
  block: (accountId: AccountId) => void;
  /** The block request failed after the call was already ended: tell the user. */
  blockFailed: () => void;
  toggleMute: () => void;
  toggleSpeaker: () => void;
  dismiss: () => void;
}

/**
 * One call at a time. The logic lives in `CallEngine` (no React, fully unit-tested); this hook only owns the
 * engine for the lifetime of the screen and renders its state. Leaving the screen ends any call and stops
 * the microphone at once.
 */
export function useCalls(api: ApiClient, me: AccountId, bus: EventBus, socketStatus: SocketStatus = "open"): CallController {
  const engine = useMemo(
    () =>
      new CallEngine({
        api,
        me,
        subscribe: (listener) => bus.subscribe(listener),
        createMedia: createCallMedia,
        now: () => Date.now(),
        setTimer: (callback, ms) => setTimeout(callback, ms),
        clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      }),
    [api, me, bus],
  );
  const view = useSyncExternalStore(engine.subscribe, engine.getState);

  useEffect(() => engine.connect(), [engine]);
  useEffect(() => {
    if (socketStatus === "open") engine.socketOpened();
  }, [socketStatus, engine]);

  return {
    phase: view.phase,
    active: view.active,
    error: view.error,
    start: (friendshipId) => engine.start(friendshipId),
    accept: () => engine.accept(),
    leave: () => engine.leave(),
    block: (accountId) => engine.block(accountId),
    blockFailed: () => engine.blockFailed(),
    toggleMute: () => engine.toggleMute(),
    toggleSpeaker: () => engine.toggleSpeaker(),
    dismiss: () => engine.dismiss(),
  };
}
