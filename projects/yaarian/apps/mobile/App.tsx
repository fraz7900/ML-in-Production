import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { ApiClient } from "./src/api/client";
import { API_BASE_URL } from "./src/config";
import { RegisterScreen } from "./src/screens/RegisterScreen";
import { InstallIdUnavailableError } from "./src/session/installId";
import { SessionStore, type StoredSession } from "./src/session/sessionStore";
import { SignedInApp } from "./src/SignedInApp";
import { messageFor } from "./src/hooks/useLoader";
import { buildRegisterRequest, type RegisterForm } from "./src/viewmodel/register";

type Auth = { kind: "loading" } | { kind: "signedOut" } | { kind: "signedIn"; session: StoredSession };

export default function App() {
  const store = useMemo(() => new SessionStore(), []);
  const [auth, setAuth] = useState<Auth>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tokenRef = useRef<string | null>(null);
  tokenRef.current = auth.kind === "signedIn" ? auth.session.sessionToken : null;
  const api = useMemo(
    () => new ApiClient({ baseUrl: API_BASE_URL, getToken: () => tokenRef.current, allowLocalDevLiveKit: __DEV__ }),
    [],
  );

  useEffect(() => {
    void store.load(new Date()).then((session) => setAuth(session === null ? { kind: "signedOut" } : { kind: "signedIn", session }));
  }, [store]);

  const register = async (form: RegisterForm) => {
    setBusy(true);
    setError(null);
    try {
      const request = buildRegisterRequest(form, await store.getOrCreateInstallId());
      if (request === null) return;
      const { accountId, handle, sessionToken, expiresAt } = await api.register(request);
      const session = { accountId, handle, sessionToken, expiresAt };
      await store.save(session);
      setAuth({ kind: "signedIn", session });
    } catch (failure) {
      setError(
        failure instanceof InstallIdUnavailableError
          ? "This device can't create a secure install id, so Yaarian can't register here."
          : messageFor(failure),
      );
    } finally {
      setBusy(false);
    }
  };

  const signOut = () => {
    void store.clear().then(() => setAuth({ kind: "signedOut" }));
  };

  return (
    <SafeAreaProvider>
      {auth.kind === "loading" ? (
        <View style={{ flex: 1, justifyContent: "center" }}>
          <ActivityIndicator />
        </View>
      ) : auth.kind === "signedOut" ? (
        <RegisterScreen busy={busy} error={error} onSubmit={(form) => void register(form)} />
      ) : (
        <SignedInApp api={api} store={store} session={auth.session} onSignOut={signOut} />
      )}
    </SafeAreaProvider>
  );
}
