/** T-039 S4.2a: the call on the test screen. Ringing, Accept, End, Block and Report are the app's own `CallLayer`. */
import type { Friendship } from "@yaarian/shared";
import { type ReactNode, useEffect, useMemo, useSyncExternalStore } from "react";
import { AppState, Text, View } from "react-native";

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
import { type Report, report } from "./harnessReport";
import { readSample, type Probed } from "./harnessStats";

/** F-T-039-1085: one phone can be ready while the other is not (its microphone, for one). */
export const READY_TEXT = "Ready. Tap Call only when both phones show Ready. One of you taps Call, the other taps Accept.";
export const CHECKING_TEXT = "Checking that both phones may call…";
export const STILL_CHECKING_TEXT = "Still checking. Check the cable and that the command is still running on the computer.";
export const REFUSED_TEXT =
  "These two phones may not call each other any more. On the computer, stop the command and start it again: it makes a new database.";
/** F-T-039-1123: a sound session that started too slowly refuses every later call until the app is closed. */
export const LOST_TEXT = "If this happens twice, close the app and open it again.";
export const BLOCKING_TEXT = "Blocking…";
export const BLOCK_UNKNOWN_TEXT = "We don't know whether the block arrived. If a red box offers Try again, tap it. If there is none, restart the command on the computer.";
/** F-T-039-1522: with no answer from the server the cable comes first. */
export const BLOCK_CABLE_TEXT = "Check the cable and that the command is still running on the computer, and wait. We don't know yet whether the block arrived.";
export const BLOCK_MISSED_TEXT = "The block did not arrive.";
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
  /** Tests give each of their two phones its own; the app has one. */
  report?: Report;
}

export const clockText = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

const REMOUNT_MS = 1_000;
/** How to call off the end of the call of a screen that is gone. */
const leaving = new WeakMap<CallRuntime, () => void>();

/**
 * F-T-039-1143: without this screen there is no End button, so a screen that is gone for good ends the call and the
 * microphone with it. A screen that is back at once (a remount) calls this again and nothing ends.
 * F-T-039-1366: in the background Android stops JavaScript timers. React Native says "background" when the activity
 * pauses, before it takes the screen away, so then the call ends at once.
 */
function endWhenGone(runtime: CallRuntime, lines: Report): () => void {
  leaving.get(runtime)?.();
  return () => {
    const end = () => {
      leaving.get(runtime)?.();
      lines.endedByScreen(runtime.controller);
      const { gen, callId } = runtime.controller.snapshot();
      runtime.controller.hangUp(gen, callId);
    };
    if (AppState.currentState === "background") return end();
    const timer = setTimeout(end, REMOUNT_MS);
    const watch = AppState.addEventListener("change", (state) => {
      if (state === "background") end();
    });
    leaving.set(runtime, () => {
      clearTimeout(timer);
      watch.remove();
      leaving.delete(runtime);
    });
  };
}

export function HarnessCall({ api, session, scope, wsOrigin, environment = null, onOnline, native, friendship, children, report: lines = report }: HarnessCallProps) {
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

  // One report for the session: lines for the call's phases, the readings and the taps on the call screen. Only the
  // session stops it; a screen only shows and passes on taps (F-T-039-1545). It is made after the call runtime, so
  // it is closed after it and hears the last end.
  useEffect(() => {
    if (runtime === null) return;
    scope.owned("harness-report", () => {
      const read = () => readSample(native.probed?.() ?? { room: null, track: null });
      const stop = lines.watch(runtime.controller, read, runtime, safetyOutboxFor(scope) ?? undefined);
      return { finish: () => Promise.resolve(), close: stop };
    });
  }, [runtime]);

  useEffect(() => (runtime === null ? undefined : endWhenGone(runtime, lines)), [runtime]);

  // F-T-039-1144: one panel, and so one poll, for both parts of the screen.
  const panel = useMemo(
    () => (runtime === null ? null : createCallPanel({ api, runtime, friendship, outbox: safetyOutboxFor(scope), alive: () => scope.state === "open" })),
    [api, runtime, friendship],
  );
  useEffect(() => panel?.start(), [panel]);

  if (runtime === null || panel === null) return <Screen title="Phone test">{children}</Screen>;
  return (
    <>
      {/* F-T-039-1124: Call directly under the words, not at the bottom edge with Android's buttons. */}
      <Screen title="Phone test">
        {children}
        <CallControls panel={panel} friendship={friendship} report={lines} />
      </Screen>
      <CallLayer scope={scope} api={api} friends={NO_FRIENDS} notices={<CallNotices panel={panel} runtime={runtime} scope={scope} report={lines} />} {...options} />
    </>
  );
}

type Panel = ReturnType<typeof createCallPanel>;

/** The words follow the button: "Ready" only where Call is offered. */
const statusText = ({ refused, block, checking, canCall }: CallPanelView): string | null => {
  if (refused) return REFUSED_TEXT;
  if (block === "sending") return BLOCKING_TEXT;
  if (block === "unknown") return checking === "long" ? BLOCK_CABLE_TEXT : BLOCK_UNKNOWN_TEXT;
  if (checking !== null) return checking === "long" ? STILL_CHECKING_TEXT : CHECKING_TEXT;
  return canCall ? READY_TEXT : null;
};

/** Under the call screen: Ready, Call and Call again. */
export function CallControls({ panel, friendship, report: lines = report }: { panel: Panel; friendship: Friendship | null; report?: Report }) {
  const view = useSyncExternalStore(panel.subscribe, panel.getSnapshot);
  if (friendship === null) return null;
  return (
    <View style={{ gap: 12 }}>
      <Notice text={statusText(view)} tone={view.refused || view.block === "unknown" ? "error" : "info"} />
      <Notice text={view.canCall && view.block === "missed" ? BLOCK_MISSED_TEXT : null} tone="error" />
      {view.canCall ? (
        <Button
          label={view.calledBefore ? "Call again" : "Call"}
          onPress={() => {
            if (panel.retired?.()) return; // a button of a screen that is gone: no line either (F-T-039-1544)
            lines.tap("call");
            panel.call();
          }}
        />
      ) : null}
      <Notice text={view.lost ? LOST_TEXT : null} />
    </View>
  );
}

/** Inside the call screen, in its notices slot: one row while connected, and the box for a failed block. */
export function CallNotices({ panel, runtime, scope, report: lines = report }: { panel: Panel; runtime: CallRuntime; scope: SessionScope; report?: Report }) {
  const view = useSyncExternalStore(panel.subscribe, panel.getSnapshot);
  const outbox = safetyOutboxFor(scope);
  return (
    <>
      {view.seconds === null ? null : (
        <Row>
          <Text>{clockText(view.seconds)}</Text>
          {view.askAgain ? <Text>{HEAR_AGAIN_TEXT}</Text> : null}
          {view.heard && !view.askAgain ? <Text>Noted.</Text> : <Button label={HEAR_LABEL} kind="secondary" onPress={() => {
            if (panel.retired?.() || panel.getSnapshot().call !== view.call) return; // F-T-039-1549
            lines.tap("hear");
            panel.heard();
          }} />}
        </Row>
      )}
      {outbox === null ? null : <SafetyNotices outbox={outbox} blockPeer={(peer) => runtime.controller.blockPeer(peer)} />}
    </>
  );
}
