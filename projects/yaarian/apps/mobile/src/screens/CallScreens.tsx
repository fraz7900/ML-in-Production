import type { AccountId, Call } from "@yaarian/shared";
import { useEffect, useState } from "react";
import { Text } from "react-native";

import type { ApiClient } from "../api/client";
import type { ActiveCallState, CallController } from "../hooks/useCalls";
import { Button, Notice, Row, Screen } from "../ui/kit";
import { SafetyPanel } from "../ui/ReportPanel";
import { ringView, startRingCountdown, type RingView } from "../viewmodel/ring";

function useRingView(call: Call): RingView {
  const [view, setView] = useState<RingView>(() => ringView(call, Date.now()));
  useEffect(() => startRingCountdown(call, setView), [call]);
  return view;
}

function OutgoingCall({ call, calls }: { call: Call; calls: CallController }) {
  const view = useRingView(call);
  return (
    <Screen title="Calling…">
      <Text>{view.label}</Text>
      {view.phase === "ringing" ? <Button label="Cancel" kind="danger" onPress={calls.cancel} /> : <Button label="Close" onPress={calls.dismiss} />}
      <Notice text={calls.error} tone="error" />
    </Screen>
  );
}

function IncomingCall({ call, calls, api }: { call: Call; calls: CallController; api: ApiClient }) {
  const view = useRingView(call);
  const expired = view.phase === "expired";
  return (
    <Screen title="Incoming call">
      <Text>{view.label}</Text>
      <Row>
        <Button label="Accept" disabled={expired} onPress={calls.accept} />
        <Button label="Decline" kind="secondary" disabled={expired} onPress={calls.decline} />
        {expired ? <Button label="Close" kind="secondary" onPress={calls.dismiss} /> : null}
      </Row>
      <SafetyPanel api={api} target={{ accountId: call.caller, context: "call", callId: call.id }} onBlocked={calls.dismiss} />
      <Notice text={calls.error} tone="error" />
    </Screen>
  );
}

function ActiveCall({ call, me, active, calls, api }: { call: Call; me: AccountId; active: ActiveCallState; calls: CallController; api: ApiClient }) {
  const friend = call.caller === me ? call.callee : call.caller;
  return (
    <Screen title="On a call">
      <Text>{active.connecting ? "Connecting…" : "Connected"}</Text>
      <Text>{active.speaking.friend ? "Your friend is speaking" : " "}</Text>
      <Text>{active.speaking.me ? "You are speaking" : " "}</Text>
      <Notice text={active.error ?? calls.error} tone="error" />
      <Row>
        <Button label={active.muted ? "Unmute" : "Mute"} kind="secondary" onPress={calls.toggleMute} />
        <Button label={active.speaker ? "Speaker off" : "Speaker on"} kind="secondary" onPress={calls.toggleSpeaker} />
        <Button label="End call" kind="danger" onPress={calls.end} />
      </Row>
      <SafetyPanel api={api} target={{ accountId: friend, context: "call", callId: call.id }} onBlocked={calls.end} />
    </Screen>
  );
}

/** Renders whichever call screen the current phase needs, or null when there is no call. */
export function CallOverlay({ api, me, calls }: { api: ApiClient; me: AccountId; calls: CallController }) {
  const { phase } = calls;
  switch (phase.kind) {
    case "idle":
      return null;
    case "outgoing":
      return <OutgoingCall call={phase.call} calls={calls} />;
    case "incoming":
      return <IncomingCall call={phase.call} calls={calls} api={api} />;
    case "active":
      return <ActiveCall call={phase.call} me={me} active={calls.active} calls={calls} api={api} />;
    case "ended":
      return (
        <Screen title="Call">
          <Text>{phase.message}</Text>
          <Button label="Done" onPress={calls.dismiss} />
        </Screen>
      );
  }
}
