import { useEffect, useMemo, useSyncExternalStore } from "react";
import { ActivityIndicator, AppState, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { watchForeground } from "./src/calls/refreshTriggers";
import { loadBackendOrigins, resolveAppEnvironment, type AppEnvironment } from "./src/config";
import { RegisterScreen } from "./src/screens/RegisterScreen";
import { appOwnerFor, deviceSessionStore } from "./src/session/appOwner";
import { STORAGE_CLEAR_TEXT } from "./src/session/authController";
import type { SessionStore } from "./src/session/sessionStore";
import { SuspendedScreen } from "./src/screens/SuspendedScreen";
import { SignedInApp } from "./src/SignedInApp";
import { Button, Notice, Screen } from "./src/ui/kit";
import { STORAGE_READ_TEXT } from "./src/viewmodel/accountTexts";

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
  const { auth, api, scopes, retryLoad, screenShown } = appOwnerFor(store, { origins, fetchImpl });
  const view = useSyncExternalStore(auth.subscribe, auth.getView);

  useEffect(() => screenShown(), [screenShown]);

  useEffect(() => watchForeground(AppState, () => auth.onForeground()), [auth]);

  const { state } = view;
  if (state.kind === "loading") {
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator />
      </View>
    );
  }
  if (state.kind === "storageError") {
    return (
      <Screen title="Yaarian">
        <Notice text={STORAGE_READ_TEXT} tone="error" />
        <Button label="Try again" onPress={retryLoad} />
        <Button label="Sign in again" kind="secondary" onPress={() => void auth.startOver()} />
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
    return <RegisterScreen busy={view.busy} error={view.error} onSubmit={(form) => void auth.register(form)} />;
  }
  // Instead of the whole app, so that no screen, notice or sound of it comes through; its socket closes with it.
  if (view.barred !== null) {
    return <SuspendedScreen barred={view.barred} onCheck={() => auth.checkAccount()} onSignOut={() => void auth.signOut()} />;
  }
  const scope = scopes.current();
  return (
    <SignedInApp
      api={api}
      session={state.session}
      wsOrigin={origins.ws}
      notice={view.notice}
      noticeTone={view.saveStatus === "pending" ? "info" : "error"}
      onSignOut={() => void auth.signOut()}
      onOnline={() => auth.onForeground()}
      onOffline={() => void auth.checkAccount()}
      environment={environment}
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
