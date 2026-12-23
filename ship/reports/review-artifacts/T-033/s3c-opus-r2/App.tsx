import { useEffect, useMemo, useSyncExternalStore } from "react";
import { ActivityIndicator, AppState, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiClient } from "./src/api/client";
import { watchForeground } from "./src/calls/refreshTriggers";
import { loadBackendOrigins, resolveAppEnvironment, type AppEnvironment } from "./src/config";
import { RegisterScreen } from "./src/screens/RegisterScreen";
import { AuthController, STORAGE_CLEAR_TEXT, STORAGE_READ_TEXT, type SessionApi } from "./src/session/authController";
import { SessionStore } from "./src/session/sessionStore";
import { ScopeOwner } from "./src/sync/sessionScope";
import { SignedInApp } from "./src/SignedInApp";
import { Button, Notice, Screen } from "./src/ui/kit";

export interface AppRootProps {
  origins: { http: string; ws: string };
  store: SessionStore;
  fetchImpl?: typeof fetch;
  /** The build environment (null when unknown: call credentials then fail closed). */
  environment?: AppEnvironment | null;
}

/**
 * One store for the whole running app, not one per mount (D-338): Android can unmount the app on "back" and mount it
 * again in the same process, and the old copy must share the new one's idea of the live session.
 */
const deviceSessionStore = new SessionStore();

/** A load that rejects has already put up the storage error screen (F-T-033-365); the error's text is not logged. */
const loadSignIn = (auth: AuthController): void => void auth.load().catch(() => undefined);

/** The signed-in or signed-out app for an already validated backend origin. */
export function AppRoot({ origins, store, fetchImpl, environment = null }: AppRootProps) {
  const { auth, api, scopes } = useMemo(() => {
    let controller: AuthController | null = null;
    const rejected = (rejectedToken: string) => void controller?.sessionRejected(rejectedToken);
    const client = new ApiClient({
      baseUrl: origins.http,
      getToken: () => controller?.token() ?? null,
      // A 401 to any signed-in call ends the session at once and returns to registration.
      onUnauthorized: rejected,
      ...(fetchImpl === undefined ? {} : { fetchImpl }),
    });
    // The session scope lives here, next to the controller, not in the SignedInApp tree (design section 1).
    const owner = new ScopeOwner(client, rejected);
    const sessionApi: SessionApi = {
      renewSession: (token, signal) => client.forSession(token, { onUnauthorized: () => undefined }).renewSession(signal),
      deleteSession: (token, signal) => client.forSession(token, { onUnauthorized: () => undefined }).deleteSession(signal),
    };
    controller = new AuthController(store, (request) => client.register(request), undefined, owner, { api: sessionApi });
    return { auth: controller, api: client, scopes: owner };
  }, [origins.http, store, fetchImpl]);
  const view = useSyncExternalStore(auth.subscribe, auth.getView);

  useEffect(() => {
    loadSignIn(auth);
    // This copy goes away (D-338): its controller stops, and the scope of a signed-in session closes, with the call
    // runtime in it. A sign-out under way is left to finish its own drain.
    return () => {
      const signedIn = auth.getView().state.kind === "signedIn";
      auth.stop();
      if (signedIn) scopes.current()?.close();
    };
  }, [auth, scopes]);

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
        <Button label="Try again" onPress={() => loadSignIn(auth)} />
        <Button label="Sign in again" kind="secondary" onPress={() => void auth.signOut()} />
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
