import type { AccountId, Call } from "@yaarian/shared";
import { useEffect, useState } from "react";
import { Text } from "react-native";

import type { ApiClient } from "../api/client";
import type { ActiveCallState, CallController, MediaStatus } from "../hooks/useCalls";
import { Button, Notice, Row, Screen } from "../ui/kit";
import { SafetyPanel } from "../ui/ReportPanel";
import { ringView, startRingCountdown, type RingView } from "../viewmodel/ring";

const MEDIA_STATUS_TEXT: Record<MediaStatus, string> = {
  connecting: "Connecting…",
  connected: "Connected",
  failed: "Couldn't connect the audio",
  disconnected: "Audio disconnected",
};

const GENERIC_FRIEND = "A friend";

function useRingView(call: Call): RingView {
  const [view, setView] = useState<RingView>(() => ringView(call, Date.now()));
  useEffect(() => startRingCountdown(call, setView), [call]);
  return view;
}

function OutgoingCall({ call, calls, api, friendHandle }: { call: Call; calls: CallController; api: ApiClient; friendHandle: string }) {
  const view = useRingView(call);
  return (
    <Screen title={`Calling ${friendHandle}…`}>
      <Text>{view.label}</Text>
      {view.phase === "ringing" ? <Button label="Cancel" kind="danger" onPress={calls.leave} /> : <Button label="Close" onPress={calls.dismiss} />}
      <SafetyPanel api={api} target={{ accountId: call.callee, context: "call", callId: call.id }} onBlocked={calls.leave} onBlockStart={() => calls.block(call.callee)} onBlockFailed={calls.blockFailed} />
      <Notice text={calls.error} tone="error" />
    </Screen>
  );
}

function IncomingCall({ call, calls, api, callerHandle }: { call: Call; calls: CallController; api: ApiClient; callerHandle: string }) {
  const view = useRingView(call);
  const expired = view.phase === "expired";
  return (
    <Screen title={`${callerHandle} is calling`}>
      <Text>{view.label}</Text>
      <Row>
        <Button label="Accept" disabled={expired} onPress={calls.accept} />
        <Button label="Decline" kind="secondary" disabled={expired} onPress={calls.leave} />
        {expired ? <Button label="Close" kind="secondary" onPress={calls.dismiss} /> : null}
      </Row>
      <SafetyPanel api={api} target={{ accountId: call.caller, context: "call", callId: call.id }} onBlocked={calls.leave} onBlockStart={() => calls.block(call.caller)} onBlockFailed={calls.blockFailed} />
      <Notice text={calls.error} tone="error" />
    </Screen>
  );
}

function ActiveCall({ call, me, active, calls, api }: { call: Call; me: AccountId; active: ActiveCallState; calls: CallController; api: ApiClient }) {
  const friend = call.caller === me ? call.callee : call.caller;
  const ready = active.status === "connected" && !active.controlsBusy;
  return (
    <Screen title="On a call">
      <Text>{MEDIA_STATUS_TEXT[active.status]}</Text>
      <Text>{active.speaking.friend ? "Your friend is speaking" : " "}</Text>
      <Text>{active.speaking.me ? "You are speaking" : " "}</Text>
      <Notice text={active.error ?? calls.error} tone="error" />
      <Row>
        <Button label={active.muted ? "Unmute" : "Mute"} kind="secondary" disabled={!ready} onPress={calls.toggleMute} />
        <Button label={active.speakerOn ? "Speaker off" : "Speaker on"} kind="secondary" disabled={!ready} onPress={calls.toggleSpeaker} />
        <Button label="End call" kind="danger" onPress={calls.leave} />
      </Row>
      <SafetyPanel api={api} target={{ accountId: friend, context: "call", callId: call.id }} onBlocked={calls.leave} onBlockStart={() => calls.block(friend)} onBlockFailed={calls.blockFailed} />
    </Screen>
  );
}

export interface CallOverlayProps {
  api: ApiClient;
  me: AccountId;
  calls: CallController;
  /** The friend's handle from the friends list, or null when unknown. */
  handleOf: (accountId: AccountId) => string | null;
}

/** Renders whichever call screen the current phase needs, or null when there is no call. */
export function CallOverlay({ api, me, calls, handleOf }: CallOverlayProps) {
  const { phase } = calls;
  switch (phase.kind) {
    case "idle":
      return null;
    case "starting":
      return (
        <Screen title="Calling…">
          <Text>Starting the call…</Text>
          <Button label="Cancel" kind="danger" onPress={calls.leave} />
        </Screen>
      );
    case "outgoing":
      return <OutgoingCall call={phase.call} calls={calls} api={api} friendHandle={handleOf(phase.call.callee) ?? GENERIC_FRIEND} />;
    case "incoming":
      return <IncomingCall call={phase.call} calls={calls} api={api} callerHandle={handleOf(phase.call.caller) ?? GENERIC_FRIEND} />;
    case "active":
      return <ActiveCall call={phase.call} me={me} active={calls.active} calls={calls} api={api} />;
    case "ended":
      return (
        <Screen title="Call">
          <Text>{phase.message}</Text>
          <Notice text={calls.error} tone="error" />
          <Button label="Done" onPress={calls.dismiss} />
        </Screen>
      );
  }
}
