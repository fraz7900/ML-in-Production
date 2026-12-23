/** T-039 S4.2a: the call on the test screen. Ringing, Accept, End, Block and Report are the app's own `CallLayer`. */
import type { Friendship } from "@yaarian/shared";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import { Text, View } from "react-native";

import { PATHS } from "../src/api/endpoints";
import type { NativeCallDeps } from "../src/calls/nativeBridges";
import { callRuntimeFor } from "../src/calls/callScope";
import type { CallRuntime } from "../src/calls/callRuntime";
import { refreshOnSocketStatus } from "../src/calls/refreshTriggers";
import { connectEvents } from "../src/events/eventSocket";
import { eventsUrl } from "../src/events/serverEvents";
import type { SignedInAppProps } from "../src/SignedInApp";
import type { SessionScope } from "../src/sync/sessionScope";
import { CallLayer } from "../src/ui/CallLayer";
import { Button, Notice, Row } from "../src/ui/kit";
import { SafetyNotices } from "../src/ui/SafetyNotices";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { createCallPanel } from "./callPanel";
import { report } from "./harnessReport";
import { readSample, type Probed } from "./harnessStats";

export const READY_TEXT = "Ready. One of you taps Call, the other taps Accept.";
export const REFUSED_TEXT =
  "These two phones may not call each other any more. On the computer, stop the command and start it again: it makes a new database.";
export const HEAR_LABEL = "I hear the other side";
/** Without friends the app's call screen says "Your friend": no handle is shown. */
const NO_FRIENDS: readonly never[] = [];

export interface HarnessCallProps extends Pick<SignedInAppProps, "api" | "session" | "wsOrigin" | "environment" | "onOnline"> {
  scope: SessionScope;
  native: NativeCallDeps & { probed?: () => Probed };
  friendship: Friendship | null;
}

export const clockText = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

const REMOUNT_MS = 1_000;
const leaving = new WeakMap<CallRuntime, ReturnType<typeof setTimeout>>();

/**
 * F-T-039-1143: without this screen there is no End button, so a screen that is gone for good ends the call and the
 * microphone with it. A screen that is back at once (a remount) calls this again and nothing ends.
 */
function endWhenGone(runtime: CallRuntime): () => void {
  clearTimeout(leaving.get(runtime));
  return () => {
    const end = () => {
      const { gen, callId } = runtime.controller.snapshot();
      runtime.controller.hangUp(gen, callId);
    };
    leaving.set(runtime, setTimeout(end, REMOUNT_MS));
  };
}

export function HarnessCall({ api, session, scope, wsOrigin, environment = null, onOnline, native, friendship }: HarnessCallProps) {
  const options = { selfId: session.accountId, environment, native, acceptEnabled: true, captureEnabled: true };
  // Made first, under the session's one key: the app's `CallLayer` below then finds this runtime.
  const runtime = callRuntimeFor(scope, options);

  useEffect(
    () =>
      connectEvents({
        url: eventsUrl(wsOrigin, PATHS.events),
        token: session.sessionToken,
        onEvent: (event) => scope.bus.publish(event),
        onStatus: (status) => {
          refreshOnSocketStatus(runtime, status);
          if (status === "open") onOnline?.();
        },
      }),
    [scope, session.sessionToken, wsOrigin],
  );

  // Once for the session's runtime: lines for the call's phases, the readings and the taps on the call screen.
  useEffect(
    () => (runtime === null ? undefined : report.watch(runtime.controller, () => readSample(native.probed?.() ?? { room: null, track: null }))),
    [runtime],
  );

  useEffect(() => (runtime === null ? undefined : endWhenGone(runtime)), [runtime]);

  if (runtime === null) return null;
  return (
    <>
      <CallControls api={api} runtime={runtime} friendship={friendship} />
      <CallLayer scope={scope} api={api} friends={NO_FRIENDS} notices={<CallNotices api={api} runtime={runtime} friendship={friendship} scope={scope} />} {...options} />
    </>
  );
}

interface PanelProps {
  api: SignedInAppProps["api"];
  runtime: CallRuntime;
  friendship: Friendship | null;
}

function usePanel({ api, runtime, friendship }: PanelProps) {
  const panel = useMemo(() => createCallPanel({ api, runtime, friendship }), [api, runtime, friendship]);
  useEffect(() => panel.start(), [panel]);
  return { panel, view: useSyncExternalStore(panel.subscribe, panel.getSnapshot) };
}

/** Under the call screen: Ready, Call and Call again. */
export function CallControls(props: PanelProps) {
  const { panel, view } = usePanel(props);
  if (props.friendship === null) return null;
  return (
    <View style={{ padding: 24, gap: 12 }}>
      <Notice text={view.refused ? REFUSED_TEXT : READY_TEXT} tone={view.refused ? "error" : "info"} />
      {view.canCall ? (
        <Button
          label={view.calledBefore ? "Call again" : "Call"}
          onPress={() => {
            report.tap("call");
            panel.call();
          }}
        />
      ) : null}
    </View>
  );
}

/** Inside the call screen, in its notices slot: one row while connected, and the box for a failed block. */
export function CallNotices({ scope, ...props }: PanelProps & { scope: SessionScope }) {
  const { panel, view } = usePanel(props);
  const outbox = safetyOutboxFor(scope);
  return (
    <>
      {view.seconds === null ? null : (
        <Row>
          <Text>{clockText(view.seconds)}</Text>
          {view.heard ? <Text>Noted.</Text> : <Button label={HEAR_LABEL} kind="secondary" onPress={() => {
            report.tap("hear");
            panel.heard();
          }} />}
        </Row>
      )}
      {outbox === null ? null : <SafetyNotices outbox={outbox} blockPeer={(peer) => props.runtime.controller.blockPeer(peer)} />}
    </>
  );
}
