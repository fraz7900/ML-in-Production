import type { CallId, Friendship } from "@yaarian/shared";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import { callRuntimeFor, type CallScopeOptions } from "../calls/callScope";
import { watchForeground, type AppStateLike } from "../calls/refreshTriggers";
import { createSnapshotStore } from "../calls/snapshotStore";
import type { ApiClient } from "../api/client";
import type { SessionScope } from "../sync/sessionScope";
import { callOverlayModel, runCallAction } from "../viewmodel/callUi";
import { CallOverlay } from "./CallOverlay";
import { SafetyPanel } from "./ReportPanel";

const UNKNOWN_FRIEND = "Your friend";
const noop = (): void => undefined;

export interface CallLayerProps extends CallScopeOptions {
  scope: SessionScope;
  api: ApiClient;
  friends: readonly Pick<Friendship, "friend" | "friendHandle">[];
  /** Tests inject it; the app uses React Native's. */
  appState?: AppStateLike;
}

/** Sits above every screen: shows the call overlay for the session's one call runtime, or nothing. */
export function CallLayer({ scope, api, friends, appState = AppState, ...options }: CallLayerProps) {
  const runtime = callRuntimeFor(scope, options);
  const store = useMemo(() => (runtime === null ? null : createSnapshotStore(runtime.controller)), [runtime]);
  useEffect(() => (runtime === null ? undefined : watchForeground(appState, () => runtime.controller.refresh())), [runtime, appState]);
  const snapshot = useSyncExternalStore(store?.subscribe ?? (() => noop), store?.getSnapshot ?? (() => null));
  if (runtime === null || snapshot === null) return null;

  const peerLabel = friends.find((friend) => friend.friend === snapshot.peerId)?.friendHandle ?? UNKNOWN_FRIEND;
  const model = callOverlayModel(snapshot, { peerLabel, acceptEnabled: runtime.acceptEnabled });
  if (model === null) return null;

  const safety =
    model.showSafety && model.peerId !== null ? (
      <SafetyPanel
        api={api}
        target={{ accountId: model.peerId as never, context: "call", ...(model.callId === null ? {} : { callId: model.callId as CallId }) }}
        blockPeer={(peerId) => runtime.controller.blockPeer(peerId)}
        onBlocked={noop}
      />
    ) : null;
  return <CallOverlay model={model} onAction={(key) => runCallAction(runtime.controller, snapshot, key)} safety={safety} />;
}
