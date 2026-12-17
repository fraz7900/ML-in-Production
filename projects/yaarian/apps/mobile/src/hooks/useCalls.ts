import type { AccountId, Call, CallId, FriendshipId } from "@yaarian/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError } from "../api/errors";
import type { ApiClient } from "../api/client";
import { createCallMedia, type CallMedia } from "../calls/liveKitRoom";
import type { EventBus } from "../events/bus";
import type { SocketStatus } from "../events/eventSocket";
import {
  INITIAL_MACHINE,
  step,
  type CallInput,
  type CallMachine,
  type CallPhase,
  type Effect,
  type SpeakingView,
} from "../viewmodel/callState";
import { messageFor } from "./useLoader";

export type MediaStatus = "connecting" | "connected" | "failed" | "disconnected";

export interface ActiveCallState {
  status: MediaStatus;
  muted: boolean;
  /** The last output selection that SUCCEEDED (the OS does not report the live route). */
  speakerOn: boolean;
  /** A mute or speaker change is in flight; controls are disabled meanwhile. */
  controlsBusy: boolean;
  speaking: SpeakingView;
  error: string | null;
}

export const INITIAL_ACTIVE: ActiveCallState = {
  status: "connecting",
  muted: false,
  speakerOn: false,
  controlsBusy: false,
  speaking: { me: false, friend: false },
  error: null,
};

const MEDIA_FAILED_TEXT = "Couldn't connect the call audio. Check your microphone permission and try again.";
const MEDIA_DROPPED_TEXT = "The audio connection was lost.";
const CONTROL_FAILED_TEXT = "That didn't work. Please try again.";

export interface CallController {
  phase: CallPhase;
  active: ActiveCallState;
  /** The last call error as friendly text (start, accept, hang-up). */
  error: string | null;
  start: (friendshipId: FriendshipId) => void;
  accept: () => void;
  /** Decline, cancel and end all leave the call: media stops locally first, then the server is told. */
  leave: () => void;
  toggleMute: () => void;
  toggleSpeaker: () => void;
  dismiss: () => void;
}

/** A failed REST call whose outcome on the server is unknown (so the call must be re-read). */
export function isAmbiguousFailure(failure: unknown): boolean {
  if (!(failure instanceof ApiError)) return true;
  return failure.code === "network" || failure.code === "invalid_response" || failure.status >= 500 || failure.status === 409;
}

/**
 * One call at a time, driven by REST answers and `call.*` events through the pure `step` machine. Media
 * (LiveKit) starts only after the call is `accepted`, and is torn down locally and immediately when the
 * call ends, is blocked, or the screen unmounts, whatever the REST outcome.
 */
export function useCalls(api: ApiClient, me: AccountId, bus: EventBus, socketStatus: SocketStatus = "open"): CallController {
  const machineRef = useRef<CallMachine>(INITIAL_MACHINE);
  const [machine, setMachine] = useState<CallMachine>(INITIAL_MACHINE);
  const [active, setActive] = useState<ActiveCallState>(INITIAL_ACTIVE);
  const [error, setError] = useState<string | null>(null);
  const mediaRef = useRef<CallMedia | null>(null);
  const seqRef = useRef(0);
  const reconciling = useRef(new Set<string>());
  const sendRef = useRef<(input: CallInput) => void>(() => undefined);

  const reconcile = useCallback(
    (callId: CallId) => {
      if (reconciling.current.has(callId)) return;
      reconciling.current.add(callId);
      api
        .getCall(callId)
        .then((call) => reconcileResult(call))
        .catch((failure: unknown) => {
          if (failure instanceof ApiError && failure.status === 404) sendRef.current({ type: "restGone", callId });
        })
        .finally(() => reconciling.current.delete(callId));

      function reconcileResult(call: Call) {
        const current = machineRef.current.phase;
        const tracked = (current.kind === "outgoing" || current.kind === "incoming" || current.kind === "active") && current.call.id === call.id;
        if (tracked) return sendRef.current({ type: "rest", call });
        if (call.state !== "ringing" && call.state !== "accepted") return sendRef.current({ type: "restGone", callId: call.id });
        // A live call we are not tracking and started ourselves (an ambiguous start): never adopt it, end it.
        if (call.caller === me) void api.actOnCall({ callId: call.id, action: call.state === "accepted" ? "end" : "cancel" }).catch(() => undefined);
      }
    },
    [api, me],
  );

  const runEffect = useCallback(
    (effect: Effect) => {
      if (effect.kind === "teardownMedia") {
        const media = mediaRef.current;
        mediaRef.current = null;
        if (media !== null) void media.teardown();
        return;
      }
      if (effect.kind === "reconcile") return reconcile(effect.callId);
      api
        .actOnCall({ callId: effect.callId, action: effect.action })
        .then((call) => sendRef.current({ type: "rest", call }))
        .catch((failure: unknown) => setError(messageFor(failure)));
    },
    [api, reconcile],
  );

  const send = useCallback(
    (input: CallInput) => {
      const result = step(machineRef.current, input, me, Date.now());
      machineRef.current = result.machine;
      setMachine(result.machine);
      for (const effect of result.effects) runEffect(effect);
    },
    [me, runEffect],
  );
  sendRef.current = send;

  useEffect(() => bus.subscribe((event) => send({ type: "server", event })), [bus, send]);

  useEffect(() => {
    if (socketStatus === "open") send({ type: "socketOpened" });
  }, [socketStatus, send]);

  // Leaving the screen ends any call and stops the microphone at once.
  useEffect(
    () => () => {
      sendRef.current({ type: "localEnd" });
      const media = mediaRef.current;
      mediaRef.current = null;
      if (media !== null) void media.teardown();
    },
    [],
  );

  const activeCallId = machine.phase.kind === "active" ? machine.phase.call.id : null;
  useEffect(() => {
    if (activeCallId === null) return;
    const media = createCallMedia();
    mediaRef.current = media;
    setActive(INITIAL_ACTIVE);
    (async () => {
      try {
        // The token and server URL come ONLY from this endpoint's response.
        const access = await api.requestRoomToken({ callId: activeCallId });
        if (media.closed) return;
        const joined = await media.join(access, {
          onSpeaking: (speaking) => setActive((state) => ({ ...state, speaking })),
          onDisconnected: () => {
            setActive((state) => ({ ...state, status: "disconnected", error: MEDIA_DROPPED_TEXT }));
            reconcile(activeCallId);
          },
        });
        if (joined) setActive((state) => ({ ...state, status: "connected" }));
      } catch (failure) {
        if (media.closed) return;
        void media.teardown();
        const text = failure instanceof ApiError ? messageFor(failure) : MEDIA_FAILED_TEXT;
        setActive((state) => ({ ...state, status: "failed", error: text }));
      }
    })();
    return () => {
      void media.teardown();
      if (mediaRef.current === media) mediaRef.current = null;
    };
  }, [api, activeCallId, reconcile]);

  const start = (friendshipId: FriendshipId) => {
    if (machineRef.current.phase.kind !== "idle" && machineRef.current.phase.kind !== "ended") return;
    const seq = ++seqRef.current;
    setError(null);
    send({ type: "startRequested", seq });
    api.startCall({ friendshipId }).then(
      (call) => send({ type: "startResult", seq, call }),
      (failure: unknown) => {
        send({ type: "startFailed", seq });
        setError(messageFor(failure));
      },
    );
  };

  const accept = () => {
    const phase = machineRef.current.phase;
    if (phase.kind !== "incoming") return;
    const callId = phase.call.id;
    api.actOnCall({ callId, action: "accept" }).then(
      (call) => send({ type: "rest", call }),
      (failure: unknown) => {
        setError(messageFor(failure));
        if (isAmbiguousFailure(failure)) reconcile(callId);
      },
    );
  };

  const runMediaControl = (operation: (media: CallMedia) => Promise<void>, onDone: () => Partial<ActiveCallState>) => {
    const media = mediaRef.current;
    if (media === null || active.status !== "connected" || active.controlsBusy) return;
    setActive((state) => ({ ...state, controlsBusy: true }));
    operation(media).then(
      () => setActive((state) => ({ ...state, ...onDone(), controlsBusy: false, error: null })),
      () => setActive((state) => ({ ...state, controlsBusy: false, error: CONTROL_FAILED_TEXT })),
    );
  };

  return {
    phase: machine.phase,
    active,
    error,
    start,
    accept,
    leave: () => send({ type: "localEnd" }),
    toggleMute: () => runMediaControl((media) => media.setMuted(!active.muted), () => ({ muted: !active.muted })),
    toggleSpeaker: () => runMediaControl((media) => media.setSpeaker(!active.speakerOn), () => ({ speakerOn: !active.speakerOn })),
    dismiss: () => send({ type: "dismiss" }),
  };
}
