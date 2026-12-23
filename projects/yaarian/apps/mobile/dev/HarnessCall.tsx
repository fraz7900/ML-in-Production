/** T-039 S4.2a: the call on the test screen. Ringing, Accept, End, Block and Report are the app's own `CallLayer`. */
import type { Friendship } from "@yaarian/shared";
import { type ReactNode, useEffect, useMemo, useSyncExternalStore } from "react";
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
import { Button, Notice, Row, Screen } from "../src/ui/kit";
import { SafetyNotices } from "../src/ui/SafetyNotices";
import { safetyOutboxFor } from "../src/viewmodel/safetyOutbox";
import { type CallPanelView, createCallPanel } from "./callPanel";
import { report } from "./harnessReport";
import { readSample, type Probed } from "./harnessStats";

/** F-T-039-1085: one phone can be ready while the other is not (its microphone, for one). */
export const READY_TEXT = "Ready. Tap Call only when both phones show Ready. One of you taps Call, the other taps Accept.";
export const CHECKING_TEXT = "Checking that both phones may call…";
export const STILL_CHECKING_TEXT = "Still checking. Check the cable and that the command is still running on the computer.";
export const REFUSED_TEXT =
  "These two phones may not call each other any more. On the computer, stop the command and start it again: it makes a new database.";
/** F-T-039-1123: a sound session that started too slowly refuses every later call until the app is closed. */
export const LOST_TEXT = "If this happens twice, close the app and open it again.";
export const HEAR_LABEL = "I hear the other side";
export const HEAR_AGAIN_TEXT = "Still hearing the other side? Tap once more.";
/** Without friends the app's call screen says "Your friend": no handle is shown. */
const NO_FRIENDS: readonly never[] = [];

export interface HarnessCallProps extends Pick<SignedInAppProps, "api" | "session" | "wsOrigin" | "environment" | "onOnline"> {
  scope: SessionScope;
  native: NativeCallDeps & { probed?: () => Probed };
  friendship: Friendship | null;
  /** What the screen says above Call. */
  children?: ReactNode;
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

export function HarnessCall({ api, session, scope, wsOrigin, environment = null, onOnline, native, friendship, children }: HarnessCallProps) {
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
    () => (runtime === null ? undefined : report.watch(runtime.controller, () => readSample(native.probed?.() ?? { room: null, track: null }), runtime)),
    [runtime],
  );

  useEffect(() => (runtime === null ? undefined : endWhenGone(runtime)), [runtime]);

  // F-T-039-1144: one panel, and so one poll, for both parts of the screen.
  const panel = useMemo(() => (runtime === null ? null : createCallPanel({ api, runtime, friendship })), [api, runtime, friendship]);
  useEffect(() => panel?.start(), [panel]);

  if (runtime === null || panel === null) return <Screen title="Phone test">{children}</Screen>;
  return (
    <>
      {/* F-T-039-1124: Call directly under the words, not at the bottom edge with Android's buttons. */}
      <Screen title="Phone test">
        {children}
        <CallControls panel={panel} friendship={friendship} />
      </Screen>
      <CallLayer scope={scope} api={api} friends={NO_FRIENDS} notices={<CallNotices panel={panel} runtime={runtime} scope={scope} />} {...options} />
    </>
  );
}

type Panel = ReturnType<typeof createCallPanel>;

const statusText = ({ refused, checking }: CallPanelView): string =>
  refused ? REFUSED_TEXT : checking === "long" ? STILL_CHECKING_TEXT : checking === "yes" ? CHECKING_TEXT : READY_TEXT;

/** Under the call screen: Ready, Call and Call again. */
export function CallControls({ panel, friendship }: { panel: Panel; friendship: Friendship | null }) {
  const view = useSyncExternalStore(panel.subscribe, panel.getSnapshot);
  if (friendship === null) return null;
  return (
    <View style={{ gap: 12 }}>
      <Notice text={statusText(view)} tone={view.refused ? "error" : "info"} />
      {view.canCall ? (
        <Button
          label={view.calledBefore ? "Call again" : "Call"}
          onPress={() => {
            report.tap("call");
            panel.call();
          }}
        />
      ) : null}
      <Notice text={view.lost ? LOST_TEXT : null} />
    </View>
  );
}

/** Inside the call screen, in its notices slot: one row while connected, and the box for a failed block. */
export function CallNotices({ panel, runtime, scope }: { panel: Panel; runtime: CallRuntime; scope: SessionScope }) {
  const view = useSyncExternalStore(panel.subscribe, panel.getSnapshot);
  const outbox = safetyOutboxFor(scope);
  return (
    <>
      {view.seconds === null ? null : (
        <Row>
          <Text>{clockText(view.seconds)}</Text>
          {view.askAgain ? <Text>{HEAR_AGAIN_TEXT}</Text> : null}
          {view.heard && !view.askAgain ? <Text>Noted.</Text> : <Button label={HEAR_LABEL} kind="secondary" onPress={() => {
            report.tap("hear");
            panel.heard();
          }} />}
        </Row>
      )}
      {outbox === null ? null : <SafetyNotices outbox={outbox} blockPeer={(peer) => runtime.controller.blockPeer(peer)} />}
    </>
  );
}
