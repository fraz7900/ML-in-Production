import { useEffect, useMemo, useSyncExternalStore } from "react";
import { ActivityIndicator, AppState, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { callRuntimeFor } from "./src/calls/callScope";
import { watchForeground } from "./src/calls/refreshTriggers";
import { loadBackendOrigins, resolveAppEnvironment, type AppEnvironment } from "./src/config";
import { ConfirmScreen } from "./src/screens/ConfirmScreen";
import { RegisterScreen } from "./src/screens/RegisterScreen";
import { SignOutQuestion } from "./src/screens/SignOutQuestion";
import { appOwnerFor, deviceSessionStore } from "./src/session/appOwner";
import type { SessionStore } from "./src/session/sessionStore";
import { SuspendedScreen } from "./src/screens/SuspendedScreen";
import { SignedInApp } from "./src/SignedInApp";
import { Button, Notice, Screen } from "./src/ui/kit";
import { useLeaveQuestion } from "./src/ui/useLeaveQuestion";
import { GIVE_UP, MAKE_NEW_ACCOUNT, STORAGE_CLEAR_TEXT, STORAGE_READ_TEXT, TRY_AGAIN } from "./src/viewmodel/accountTexts";
import { overlayShown } from "./src/viewmodel/callUi";

export interface AppRootProps {
  origins: { http: string; ws: string };
  store: SessionStore;
  fetchImpl?: typeof fetch;
  /** The build environment (null when unknown: call credentials then fail closed). */
  environment?: AppEnvironment | null;
}

/** The signed-in or signed-out app for an already validated backend origin. */
export function AppRoot({ origins, store, fetchImpl, environment = null }: AppRootProps) {
  // The sign-in belongs to the running app, not to this screen (D-342): appearing shows it, and going away takes only
  // this screen's own listeners with it.
  const { auth, api, scopes, update, retryLoad, screenShown } = appOwnerFor(store, { origins, fetchImpl });
  const view = useSyncExternalStore(auth.subscribe, auth.getView);
  const updateState = useSyncExternalStore(update.subscribe, update.getState);

  useEffect(() => screenShown(), [screenShown]);

  useEffect(
    () =>
      watchForeground(AppState, () => {
        auth.onForeground();
        update.front();
      }),
    [auth, update],
  );

  const leaving = useLeaveQuestion(view, auth.getView);
  const { question } = leaving;

  const { state } = view;
  if (state.kind === "loading") {
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator />
      </View>
    );
  }
  if (state.kind === "storageError") {
    if (question !== null) {
      const tryAgain = () => {
        leaving.close();
        void retryLoad();
      };
      return (
        <ConfirmScreen
          title="Yaarian"
          text={STORAGE_READ_TEXT}
          keepLabel={TRY_AGAIN}
          onKeep={tryAgain}
          goLabel={GIVE_UP}
          onGo={leaving.confirm(question, () => void auth.startOver())}
        />
      );
    }
    return (
      <Screen title="Yaarian">
        <Notice text={STORAGE_READ_TEXT} tone="error" />
        <Button label={TRY_AGAIN} onPress={retryLoad} />
        <Button label={MAKE_NEW_ACCOUNT} kind="secondary" onPress={() => leaving.ask({ kind: "giveUp" })} />
      </Screen>
    );
  }
  if (state.kind === "signingOut") {
    if (!state.failed) {
      return (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <ActivityIndicator />
        </View>
      );
    }
    return (
      <Screen title="Yaarian">
        <Notice text={view.error ?? STORAGE_CLEAR_TEXT} tone="error" />
        <Button label="Try again" onPress={() => void auth.retrySignOut()} />
      </Screen>
    );
  }
  if (state.kind === "signedOut") {
    return (
      <RegisterScreen
        busy={view.busy}
        error={view.error}
        goodNews={view.goodNews}
        tooOld={updateState !== "none"}
        invited={view.invited}
        onSubmit={(form, closeAccount, invitation) => auth.register(form, closeAccount, invitation)}
      />
    );
  }
  // Instead of the whole app, so that no screen, notice or sound of it comes through; its socket closes with it.
  if (view.barred !== null) {
    return <SuspendedScreen barred={view.barred} onCheck={() => auth.checkAccount()} onSignOut={() => void auth.signOut()} />;
  }
  const scope = scopes.current();
  const { accountId, sessionToken } = state.session;
  const calls = () => (scope === null ? null : (callRuntimeFor(scope, { selfId: accountId, environment })?.controller ?? null));
  return (
    <SignedInApp
      api={api}
      session={state.session}
      wsOrigin={origins.ws}
      notice={view.notice}
      noticeTone={view.saveStatus === "pending" ? "info" : "error"}
      // Not over a call's screen (F-T-048-381): the call is read at the tap, so one that rings in that moment wins.
      onSignOut={() => {
        const shown = calls()?.snapshot();
        if (shown === undefined || !overlayShown(shown)) leaving.ask({ kind: "signOut", token: sessionToken });
      }}
      onOnline={() => auth.onForeground()}
      onOffline={() => void auth.checkAccount()}
      onRefused={() => auth.renewNow(sessionToken)}
      cover={
        question === null ? null : (
          <SignOutQuestion calls={calls()} onStay={leaving.close} onSignOut={leaving.confirm(question, () => void auth.signOut())} />
        )
      }
      environment={environment}
      update={updateState}
      onUpdateNotNow={() => update.notNow()}
      {...(scope === null ? {} : { scope })}
    />
  );
}

export default function App() {
  const origins = useMemo(loadBackendOrigins, []);
  const environment = useMemo(() => resolveAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV, __DEV__), []);
  return (
    <SafeAreaProvider>
      {origins.ok ? (
        <AppRoot origins={origins} store={deviceSessionStore} environment={environment} />
      ) : (
        <Screen title="Yaarian">
          <Notice text={`This build can't start: ${origins.reason}.`} tone="error" />
        </Screen>
      )}
    </SafeAreaProvider>
  );
}
