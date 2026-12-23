import type { AccountId, CallId, Friendship } from "@yaarian/shared";
import { useEffect, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";
import { AppState } from "react-native";

import { callRuntimeFor, type CallScopeOptions } from "../calls/callScope";
import { watchForeground, type AppStateLike } from "../calls/refreshTriggers";
import { createSnapshotStore } from "../calls/snapshotStore";
import type { ApiClient } from "../api/client";
import type { SessionScope } from "../sync/sessionScope";
import { callOverlayModel, runCallAction } from "../viewmodel/callUi";
import { nextPeerLabel, UNKNOWN_FRIEND, type PeerLabel } from "../viewmodel/peerLabel";
import { safetyOutboxFor } from "../viewmodel/safetyOutbox";
import { CallOverlay } from "./CallOverlay";
import { SafetyPanel } from "./ReportPanel";

const noop = (): void => undefined;
/** On a call `blockFromView` decides what becomes of a failed Block, not the panel. */
const alwaysSeen = (): boolean => true;

export interface CallLayerProps extends CallScopeOptions {
  scope: SessionScope;
  api: ApiClient;
  friends: readonly Pick<Friendship, "friend" | "friendHandle">[];
  /** Tests inject it; the app uses React Native's. */
  appState?: AppStateLike;
  /** The box for failed blocks and reports: shown on the call's screen while there is one, else by itself. */
  notices?: ReactNode;
}

/** Sits above every screen: shows the call overlay for the session's one call runtime, or nothing. */
export function CallLayer({ scope, api, friends, appState = AppState, notices = null, ...options }: CallLayerProps) {
  const runtime = callRuntimeFor(scope, options);
  const store = useMemo(() => (runtime === null ? null : createSnapshotStore(runtime.controller)), [runtime]);
  useEffect(() => (runtime === null ? undefined : watchForeground(appState, () => runtime.controller.refresh())), [runtime, appState]);
  const snapshot = useSyncExternalStore(store?.subscribe ?? (() => noop), store?.getSnapshot ?? (() => null));
  /**
   * F-T-015-710: a failed Block ends the call locally and unmounts the panel, so the ended call says it. It is kept with
   * the session, fenced to that ended slot, so that a screen built again still says it (F-T-033-582).
   */
  const outbox = safetyOutboxFor(scope);
  const saidOnCall = useSyncExternalStore(outbox?.subscribe ?? (() => noop), outbox?.getSaidOnCall ?? (() => null));
  /** F-T-041-822: keep the shown peer handle until the call screen closes so a block removal never falls back. */
  const keptPeer = useRef<PeerLabel | null>(null);
  const shown = runtime !== null && snapshot !== null && snapshot.phase !== "idle" && snapshot.overlay;
  const found = shown ? friends.find((friend) => friend.friend === snapshot.peerId)?.friendHandle : undefined;
  keptPeer.current = nextPeerLabel(keptPeer.current, shown ? snapshot.peerId : null, found, shown);
  if (runtime === null || snapshot === null) return null;

  const peerHandle = keptPeer.current?.name ?? null;
  const peerLabel = peerHandle ?? UNKNOWN_FRIEND;
  const blockFailed = saidOnCall !== null && saidOnCall.gen === snapshot.gen && snapshot.phase === "ended";
  const model = callOverlayModel(snapshot, { peerLabel, acceptEnabled: runtime.acceptEnabled, blockFailed });
  if (model === null) return notices;

  /** The Block control belongs to the displayed call: once another call replaced it, a retained press touches nothing (F-T-015-711). */
  const blockFromView = async (peerId: string): Promise<"ok" | "failed"> => {
    const { controller } = runtime;
    const shown = controller.snapshot();
    if (shown.gen !== model.gen || shown.callId !== model.callId) return "failed";
    const request = { kind: "block", accountId: peerId as AccountId } as const;
    const since = outbox?.started(request) ?? 0; // the request belongs to the session from here, whatever becomes of the screen
    const pending = controller.blockPeer(peerId);
    const endedGen = controller.snapshot().gen; // the local teardown already ran synchronously
    const result = await pending;
    // F-T-015-723: a late failure is said by the call that issued it only while that ended call is there; else by the box.
    if (result === "failed") outbox?.failedOnCall(request, peerHandle, since, endedGen, controller);
    else outbox?.sent(request);
    return result;
  };

  const safety =
    model.showSafety && model.peerId !== null ? (
      <SafetyPanel
        key={model.peerId} // another person's call gets its own controls: no open form, no message about the first
        api={api}
        target={{ accountId: model.peerId as never, context: "call", ...(model.callId === null ? {} : { callId: model.callId as CallId }) }}
        blockPeer={blockFromView}
        onBlocked={noop}
        name={peerHandle}
        outbox={outbox}
        blockFailureSeen={alwaysSeen}
      />
    ) : null;
  const onAction = (key: Parameters<typeof runCallAction>[2]) => {
    if (key === "dismiss" && runtime.controller.snapshot().gen === snapshot.gen) outbox?.read("call"); // the person closes it
    runCallAction(runtime.controller, snapshot, key);
  };
  return <CallOverlay model={model} onAction={onAction} safety={safety} notices={notices} />;
}
