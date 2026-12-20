import type { CallId, Friendship } from "@yaarian/shared";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";

import type { CallRuntime } from "../calls/callRuntime";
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
  /** F-T-015-710: a failed Block ends the call locally and unmounts the panel, so its notice lives here, fenced to that ended slot. */
  const [blockFailure, setBlockFailure] = useState<{ runtime: CallRuntime; gen: number } | null>(null);
  if (runtime === null || snapshot === null) return null;

  const peerLabel = friends.find((friend) => friend.friend === snapshot.peerId)?.friendHandle ?? UNKNOWN_FRIEND;
  const blockFailed = blockFailure !== null && blockFailure.runtime === runtime && blockFailure.gen === snapshot.gen && snapshot.phase === "ended";
  const model = callOverlayModel(snapshot, { peerLabel, acceptEnabled: runtime.acceptEnabled, blockFailed });
  if (model === null) return null;

  /** The Block control belongs to the displayed call: once another call replaced it, a retained press touches nothing (F-T-015-711). */
  const blockFromView = async (peerId: string): Promise<"ok" | "failed"> => {
    const { controller } = runtime;
    const shown = controller.snapshot();
    if (shown.gen !== model.gen || shown.callId !== model.callId) return "failed";
    const pending = controller.blockPeer(peerId);
    const endedGen = controller.snapshot().gen; // the local teardown already ran synchronously
    const result = await pending;
    // F-T-015-723: a late result only touches the state of the view that issued it (same runtime, same ended generation)
    const stillShown = controller.snapshot().gen === endedGen;
    setBlockFailure((current) => {
      if (result === "failed") return stillShown ? { runtime, gen: endedGen } : current;
      return current !== null && current.runtime === runtime && current.gen === endedGen ? null : current;
    });
    return result;
  };

  const safety =
    model.showSafety && model.peerId !== null ? (
      <SafetyPanel
        api={api}
        target={{ accountId: model.peerId as never, context: "call", ...(model.callId === null ? {} : { callId: model.callId as CallId }) }}
        blockPeer={blockFromView}
        onBlocked={noop}
      />
    ) : null;
  return <CallOverlay model={model} onAction={(key) => runCallAction(runtime.controller, snapshot, key)} safety={safety} />;
}
