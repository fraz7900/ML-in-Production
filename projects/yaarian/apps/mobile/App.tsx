import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiClient } from "./src/api/client";
import { loadBackendOrigins } from "./src/config";
import { messageFor } from "./src/hooks/useLoader";
import { RegisterScreen } from "./src/screens/RegisterScreen";
import { InstallIdUnavailableError } from "./src/session/installId";
import { SessionStore, type StoredSession } from "./src/session/sessionStore";
import { SignedInApp } from "./src/SignedInApp";
import { Button, Notice, Screen } from "./src/ui/kit";
import { buildRegisterRequest, type RegisterForm } from "./src/viewmodel/register";

type Auth =
  | { kind: "loading" }
  /** The secure store could not be read: recoverable with a retry or by starting over. */
  | { kind: "storageError" }
  | { kind: "signedOut" }
  | { kind: "signedIn"; session: StoredSession };

const STORAGE_READ_TEXT = "Yaarian couldn't read your saved sign-in from this phone's secure storage.";
const STORAGE_SAVE_TEXT = "You're signed in, but this phone couldn't save it, so you may need to sign in again next time.";
const STORAGE_CLEAR_TEXT = "You're signed out here, but this phone couldn't delete the saved sign-in. It may come back next time.";
const INSTALL_ID_TEXT = "This device can't create a secure install id, so Yaarian can't register here.";

export interface AppRootProps {
  origins: { http: string; ws: string };
  store: SessionStore;
  fetchImpl?: typeof fetch;
  allowLocalDevLiveKit?: boolean;
}

/** The signed-in or signed-out app for an already validated backend origin. */
export function AppRoot({ origins, store, fetchImpl, allowLocalDevLiveKit = false }: AppRootProps) {
  const [auth, setAuth] = useState<Auth>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = auth.kind === "signedIn" ? auth.session.sessionToken : null;
  const api = useMemo(
    () =>
      new ApiClient({
        baseUrl: origins.http,
        getToken: () => tokenRef.current,
        allowLocalDevLiveKit,
        ...(fetchImpl === undefined ? {} : { fetchImpl }),
      }),
    [origins.http, allowLocalDevLiveKit, fetchImpl],
  );

  const loadSession = () => {
    setAuth({ kind: "loading" });
    store.load(new Date()).then(
      (session) => setAuth(session === null ? { kind: "signedOut" } : { kind: "signedIn", session }),
      () => setAuth({ kind: "storageError" }),
    );
  };
  useEffect(() => {
    loadSession();
  }, [store]);

  const register = async (form: RegisterForm) => {
    setBusy(true);
    setError(null);
    try {
      const request = buildRegisterRequest(form, await store.getOrCreateInstallId());
      if (request === null) return;
      const { accountId, handle, sessionToken, expiresAt } = await api.register(request);
      const session = { accountId, handle, sessionToken, expiresAt };
      setNotice(null);
      try {
        await store.save(session);
      } catch {
        setNotice(STORAGE_SAVE_TEXT);
      }
      setAuth({ kind: "signedIn", session });
    } catch (failure) {
      setError(failure instanceof InstallIdUnavailableError ? INSTALL_ID_TEXT : messageFor(failure));
    } finally {
      setBusy(false);
    }
  };

  /** Always ends the session in memory; a failure to erase the stored copy is reported, not hidden. */
  const signOut = async () => {
    let cleared = true;
    try {
      await store.clear();
    } catch {
      cleared = false;
    }
    setError(cleared ? null : STORAGE_CLEAR_TEXT);
    setAuth({ kind: "signedOut" });
  };

  if (auth.kind === "loading") {
    return (
      <View style={{ flex: 1, justifyContent: "center" }}>
        <ActivityIndicator />
      </View>
    );
  }
  if (auth.kind === "storageError") {
    return (
      <Screen title="Yaarian">
        <Notice text={STORAGE_READ_TEXT} tone="error" />
        <Button label="Try again" onPress={loadSession} />
        <Button label="Sign in again" kind="secondary" onPress={() => void signOut()} />
      </Screen>
    );
  }
  if (auth.kind === "signedOut") return <RegisterScreen busy={busy} error={error} onSubmit={(form) => void register(form)} />;
  return <SignedInApp api={api} store={store} session={auth.session} wsOrigin={origins.ws} notice={notice} onSignOut={() => void signOut()} />;
}

export default function App() {
  const origins = useMemo(loadBackendOrigins, []);
  const store = useMemo(() => new SessionStore(), []);
  return (
    <SafeAreaProvider>
      {origins.ok ? (
        <AppRoot origins={origins} store={store} allowLocalDevLiveKit={__DEV__} />
      ) : (
        <Screen title="Yaarian">
          <Notice text={`This build can't start: ${origins.reason}.`} tone="error" />
        </Screen>
      )}
    </SafeAreaProvider>
  );
}
