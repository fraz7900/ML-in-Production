/**
 * T-039 S4.1: the test screen for two real phones. `index.ts` loads it only in a development build with
 * `EXPO_PUBLIC_CALL_HARNESS=1`. It shows no handle, id, address or token, and logs nothing.
 */
import { useEffect, useMemo, useState, type ComponentProps } from "react";
import { Text, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AppRoot, type AppScreens } from "../App";
import { SESSION_ENDED_TEXT } from "../src/session/authController";
import { errorText } from "../src/viewmodel/errorText";
import { type BackendOrigins, DEV_BACKEND_ORIGIN, loadBackendOrigins, resolveAppEnvironment } from "../src/config";
import type { RegisterScreen } from "../src/screens/RegisterScreen";
import { deviceSessionStore } from "../src/session/appOwner";
import type { SignedInAppProps } from "../src/SignedInApp";
import type { SessionScope } from "../src/sync/sessionScope";
import { Button, Notice, Screen } from "../src/ui/kit";
import { HarnessCall } from "./HarnessCall";
import { report } from "./harnessReport";
import { createHarnessNative } from "./harnessNative";
import { pairPhones, type PairingResult, type PairingStep, type PairingStop } from "./pairing";

export const START_TEXT =
  "I am 18 or older and accept the terms. This phone becomes friends with the other test phone, sends it one message and allows calls with it.";
export const NEW_RUN_TEXT = "On the computer, stop the command and start it again: it makes a new database.";
export const STEP_TEXT: Record<PairingStep, string> = {
  profile: "Setting up this phone…",
  search: "Looking for the other phone. Tap Start on it.",
  friends: "Connecting the two phones…",
  message: "Sending one message…",
  consent: "Allowing calls…",
  microphone: "Allow the microphone when asked.",
};
export const STOP_TEXT: Record<PairingStop, string> = {
  ambiguous: `More than one other phone was found. ${NEW_RUN_TEXT}`,
  timeout: "This took too long. Check the cable, the computer and that Start was tapped on the other phone. Then tap Try again.",
  microphone_denied: "The microphone is off. Allow it for Yaarian in the phone's Settings, then tap Try again.",
  refused: `The server refused this, and trying again will not help. ${NEW_RUN_TEXT}`,
  not_found: `The server no longer finds the other phone. ${NEW_RUN_TEXT}`,
  // These two are not normally seen: a lost sign-in shows Start again, and a cancelled run belongs to a screen that left.
  signed_out: "Signed out. Tap Try again.",
  cancelled: "Stopped. Tap Try again.",
};

/** What has been reached when a pairing step begins, in the words of the reading line. */
const REACHED: Partial<Record<PairingStep, "profile" | "found" | "friends" | "warm" | "consent">> = {
  search: "profile",
  friends: "found",
  message: "friends",
  consent: "warm",
  microphone: "consent",
};

/** Letters only, so that it is a valid nickname and names nobody. */
export function randomHandle(random: () => number = Math.random): string {
  return `Tester${Array.from({ length: 10 }, () => String.fromCharCode(97 + Math.floor(random() * 26))).join("")}`;
}

/** Draws nothing: writes the line for a registration that failed. */
function ReportedFailure({ error }: { error: string | null }) {
  useEffect(() => {
    if (error === null) return;
    report.phase(
      "stopped",
      error.startsWith(SESSION_ENDED_TEXT) ? "signed_out" : error === errorText("conflict") ? "existing_account" : error === errorText("network") ? "no_connection" : "refused",
    );
  }, [error]);
  return null;
}

/** F-T-039-1061: restarting the command makes a new database, so it is advised only where that is the cure. */
function startAdvice(error: string): string {
  if (error.startsWith(SESSION_ENDED_TEXT)) return "This is a new run. Tap Start."; // a sign-in of an earlier run
  if (error === errorText("network")) return `${error} Check the cable and that the command is still running on the computer.`;
  // A phone that already has an account (409) gets the app's general sentence.
  return error === errorText("conflict") ? `${error} ${NEW_RUN_TEXT}` : error;
}

export function HarnessStart({ busy, error, onSubmit }: ComponentProps<typeof RegisterScreen>) {
  return (
    <Screen title="Phone test">
      <Text>{START_TEXT}</Text>
      <Button
        label="Start"
        disabled={busy}
        onPress={() => {
          report.tap("start");
          report.phase("start");
          onSubmit({ handle: randomHandle(), declaredAdult: true, acceptedTerms: true });
        }}
      />
      <Notice text={error === null ? null : startAdvice(error)} tone="error" />
      <ReportedFailure error={error} />
    </Screen>
  );
}

/**
 * One set of native parts for a session: the call runtime keeps the first one, and the report has to read that one,
 * whatever becomes of the screen (F-T-039-1541).
 */
const natives = new WeakMap<SessionScope, ReturnType<typeof createHarnessNative>>();
/** A pairing that succeeded is the session's: a screen built anew does not look for a partner again (F-T-039-1551). */
const pairs = new WeakMap<SessionScope, PairingResult>();

function nativeFor(scope: SessionScope | undefined): ReturnType<typeof createHarnessNative> {
  if (scope === undefined) return createHarnessNative();
  const native = natives.get(scope) ?? createHarnessNative();
  natives.set(scope, native);
  return native;
}

export function HarnessPairing({ api: rootApi, session, scope, wsOrigin, environment = null, onOnline, notice = null, noticeTone = "error" }: SignedInAppProps) {
  const native = useMemo(() => nativeFor(scope), [scope]);
  // The session's own client, as in `SignedInApp`: its 401 closes the scope and brings Start back.
  const api = useMemo(() => scope?.api ?? rootApi.forSession(session.sessionToken), [scope, rootApi, session.sessionToken]);
  const [step, setStep] = useState<PairingStep>("profile");
  const [result, setResult] = useState<PairingResult | null>(() => (scope === undefined ? null : (pairs.get(scope) ?? null)));
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (scope !== undefined && pairs.has(scope)) return undefined;
    const controller = new AbortController();
    setResult(null);
    report.phase("registered");
    const onStep = (next: PairingStep) => {
      setStep(next);
      const reached = REACHED[next];
      if (reached !== undefined) report.phase(reached);
    };
    void pairPhones({ api, me: session.accountId, requestMicrophone: native.capture.requestPermission, onStep, signal: controller.signal }).then((done) => {
      if (controller.signal.aborted) return;
      setResult(done);
      if (done.ok) {
        if (scope !== undefined) pairs.set(scope, done);
        report.phase("microphone");
        report.phase("ready");
      } else if (done.reason !== "cancelled") report.phase("stopped", done.reason === "ambiguous" ? "pairing_ambiguous" : done.reason);
    });
    return () => controller.abort();
  }, [api, session.accountId, attempt]);

  // Once ready, the words under the screen (Ready, Call) are the call part's.
  const text = result === null ? STEP_TEXT[step] : result.ok ? null : STOP_TEXT[result.reason];
  const words = (
    <>
      <Notice text={notice} tone={noticeTone} />
      <Notice text={text} tone={result?.ok === false ? "error" : "info"} />
      {result?.ok === false ? <Button label="Try again" onPress={() => setAttempt(attempt + 1)} /> : null}
    </>
  );
  // The call part is there from the start, not from Ready: the other phone may call before this one is done.
  return (
    <View style={{ flex: 1 }}>
      {scope === undefined ? (
        <Screen title="Phone test">{words}</Screen>
      ) : (
        <HarnessCall {...{ api, session, scope, wsOrigin, environment, native }} {...(onOnline === undefined ? {} : { onOnline })} friendship={result?.ok === true ? result.friendship : null}>
          {words}
        </HarnessCall>
      )}
    </View>
  );
}

const SCREENS: AppScreens = { signedOut: HarnessStart, signedIn: HarnessPairing };

/** F-T-039-1081: it registers and pairs by itself, so only against the backend that the phone command started. */
function harnessOrigins(): BackendOrigins {
  const loaded = loadBackendOrigins();
  if (!loaded.ok || loaded.http === DEV_BACKEND_ORIGIN) return loaded;
  return { ok: false, reason: "the test screen only works when the phone command on the computer starts it" }; // no address (1267)
}

export default function CallHarness() {
  const origins = useMemo(harnessOrigins, []);
  const environment = useMemo(() => resolveAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV, __DEV__), []);
  return (
    <SafeAreaProvider>
      {origins.ok ? (
        <AppRoot origins={origins} store={deviceSessionStore} environment={environment} screens={SCREENS} />
      ) : (
        <Screen title="Phone test">
          <Notice text={`This build can't start: ${origins.reason}.`} tone="error" />
        </Screen>
      )}
    </SafeAreaProvider>
  );
}
