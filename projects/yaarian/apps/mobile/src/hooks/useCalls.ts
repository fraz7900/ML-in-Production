import type { AccountId, FriendshipId } from "@yaarian/shared";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import type { ApiClient } from "../api/client";
import { joinCallRoom, type CallRoom } from "../calls/liveKitRoom";
import type { EventBus } from "../events/bus";
import { callReducer, IDLE, type CallPhase, type SpeakingView } from "../viewmodel/callState";
import { messageFor } from "./useLoader";

export interface ActiveCallState {
  connecting: boolean;
  muted: boolean;
  speaker: boolean;
  speaking: SpeakingView;
  error: string | null;
}

const INITIAL_ACTIVE: ActiveCallState = {
  connecting: true,
  muted: false,
  speaker: false,
  speaking: { me: false, friend: false },
  error: null,
};

export interface CallController {
  phase: CallPhase;
  active: ActiveCallState;
  error: string | null;
  start: (friendshipId: FriendshipId) => void;
  accept: () => void;
  decline: () => void;
  cancel: () => void;
  end: () => void;
  toggleMute: () => void;
  toggleSpeaker: () => void;
  dismiss: () => void;
}

/** Drives one call at a time from REST answers and `call.*` events; media only after `accepted`. */
export function useCalls(api: ApiClient, me: AccountId, bus: EventBus): CallController {
  const [phase, dispatch] = useReducer(
    (current: CallPhase, input: Parameters<typeof callReducer>[1]) => callReducer(current, input, me, Date.now()),
    IDLE,
  );
  const [active, setActive] = useState<ActiveCallState>(INITIAL_ACTIVE);
  const [error, setError] = useState<string | null>(null);
  const roomRef = useRef<CallRoom | null>(null);
  const activeCallId = phase.kind === "active" ? phase.call.id : null;

  useEffect(() => bus.subscribe((event) => dispatch({ type: "server", event })), [bus]);

  useEffect(() => {
    if (activeCallId === null) return;
    let cancelled = false;
    setActive(INITIAL_ACTIVE);
    (async () => {
      try {
        // The token and server URL come ONLY from this endpoint's response.
        const access = await api.requestRoomToken({ callId: activeCallId });
        const room = await joinCallRoom(access, {
          onSpeaking: (speaking) => setActive((state) => ({ ...state, speaking })),
          onDisconnected: () => setActive((state) => ({ ...state, connecting: false })),
        });
        if (cancelled) {
          await room.disconnect();
          return;
        }
        roomRef.current = room;
        setActive((state) => ({ ...state, connecting: false }));
      } catch (failure) {
        if (!cancelled) setActive((state) => ({ ...state, connecting: false, error: messageFor(failure) }));
      }
    })();
    return () => {
      cancelled = true;
      const room = roomRef.current;
      roomRef.current = null;
      if (room !== null) void room.disconnect();
    };
  }, [api, activeCallId]);

  const run = useCallback(async (action: () => Promise<Parameters<typeof callReducer>[1] | null>) => {
    try {
      const input = await action();
      if (input !== null) dispatch(input);
      setError(null);
    } catch (failure) {
      setError(messageFor(failure));
    }
  }, []);

  const callAction = (action: "accept" | "decline" | "cancel" | "end") => () => {
    if (phase.kind === "idle" || phase.kind === "ended") return;
    void run(async () => ({ type: "call", call: await api.actOnCall({ callId: phase.call.id, action }) }));
  };

  return {
    phase,
    active,
    error,
    start: (friendshipId) => void run(async () => ({ type: "call", call: await api.startCall({ friendshipId }) })),
    accept: callAction("accept"),
    decline: callAction("decline"),
    cancel: callAction("cancel"),
    end: callAction("end"),
    toggleMute: () => {
      const muted = !active.muted;
      void roomRef.current?.setMuted(muted).then(() => setActive((state) => ({ ...state, muted })));
    },
    toggleSpeaker: () => {
      const speaker = !active.speaker;
      void roomRef.current?.setSpeaker(speaker).then(() => setActive((state) => ({ ...state, speaker })));
    },
    dismiss: () => dispatch({ type: "dismiss" }),
  };
}
