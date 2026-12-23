import { useEffect, useMemo, useSyncExternalStore, type ComponentProps, type ComponentType } from "react";
import { ActivityIndicator, AppState, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { watchForeground } from "./src/calls/refreshTriggers";
import { loadBackendOrigins, resolveAppEnvironment, type AppEnvironment } from "./src/config";
import { RegisterScreen } from "./src/screens/RegisterScreen";
import { appOwnerFor, deviceSessionStore } from "./src/session/appOwner";
import { STORAGE_CLEAR_TEXT, STORAGE_READ_TEXT } from "./src/session/authController";
import type { SessionStore } from "./src/session/sessionStore";
import { SignedInApp, type SignedInAppProps } from "./src/SignedInApp";
import { Button, Notice, Screen } from "./src/ui/kit";

export interface AppRootProps {
  origins: { http: string; ws: string };
  store: SessionStore;
  fetchImpl?: typeof fetch;
  /** The build environment (null when unknown: call credentials then fail closed). */
  environment?: AppEnvironment | null;
  /** What is shown signed out and signed in; only the development test harness (T-039 S4.1) passes its own. */
  screens?: AppScreens;
}

export interface AppScreens {
  signedOut: ComponentType<ComponentProps<typeof RegisterScreen>>;
  signedIn: ComponentType<SignedInAppProps>;
}

const APP_SCREENS: AppScreens = { signedOut: RegisterScreen, signedIn: SignedInApp };

/** The signed-in or signed-out app for an already validated backend origin. */
export function AppRoot({ origins, store, fetchImpl, environment = null, screens = APP_SCREENS }: AppRootProps) {
  const { signedOut: SignedOut, signedIn: SignedIn } = screens;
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
    return <SignedOut busy={view.busy} error={view.error} onSubmit={(form) => void auth.register(form)} />;
  }
  const scope = scopes.current();
  return (
    <SignedIn
      api={api}
      session={state.session}
      wsOrigin={origins.ws}
      notice={view.notice}
      noticeTone={view.saveStatus === "pending" ? "info" : "error"}
      onSignOut={() => void auth.signOut()}
      onOnline={() => auth.onForeground()}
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
