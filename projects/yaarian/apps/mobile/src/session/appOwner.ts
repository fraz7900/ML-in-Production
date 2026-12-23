import { ApiClient } from "../api/client";
import { ScopeOwner } from "../sync/sessionScope";
import { AuthController, type SessionApi } from "./authController";
import { SessionStore } from "./sessionStore";

/** The store of the running app: one for the whole process, so there is one owner. */
export const deviceSessionStore = new SessionStore();

export interface AppConnection {
  origins: { http: string; ws: string };
  fetchImpl: typeof fetch | undefined;
}

/**
 * What the app keeps for as long as it runs (D-342). A screen can be taken down and built again at any moment; it only
 * shows this. So a registration, a sign-out and a renewal that are under way end normally, and nothing runs twice.
 */
export interface AppOwner {
  auth: AuthController;
  api: ApiClient;
  scopes: ScopeOwner;
  /** Reads the saved sign-in (again). A load that rejects has already put up the storage error screen. */
  load: () => void;
  /** Each screen calls this as it appears: the first restores the sign-in, a later one is a return to the app. */
  screenShown: () => void;
}

function createOwner(store: SessionStore, { origins, fetchImpl }: AppConnection): AppOwner {
  let controller: AuthController | null = null;
  const rejected = (rejectedToken: string) => void controller?.sessionRejected(rejectedToken);
  const api = new ApiClient({
    baseUrl: origins.http,
    getToken: () => controller?.token() ?? null,
    // A 401 to any signed-in call ends the session at once and returns to registration.
    onUnauthorized: rejected,
    ...(fetchImpl === undefined ? {} : { fetchImpl }),
  });
  // The session scope lives here, next to the controller, not in a screen (client-sync.md section 1).
  const scopes = new ScopeOwner(api, rejected);
  const sessionApi: SessionApi = {
    renewSession: (token, signal) => api.forSession(token, { onUnauthorized: () => undefined }).renewSession(signal),
    deleteSession: (token, signal) => api.forSession(token, { onUnauthorized: () => undefined }).deleteSession(signal),
  };
  const auth = new AuthController(store, (request) => api.register(request), undefined, scopes, { api: sessionApi });
  controller = auth;
  // The error's text is not logged (F-T-033-365).
  const load = (): void => void auth.load().catch(() => undefined);
  let shown = false;
  const screenShown = (): void => {
    if (shown) return auth.onForeground();
    shown = true;
    load();
  };
  return { auth, api, scopes, load, screenShown };
}

const owners = new WeakMap<SessionStore, { connection: AppConnection; owner: AppOwner }>();

/** The one owner for this store. Asking with another connection is a mistake of the caller and fails. */
export function appOwnerFor(store: SessionStore, connection: AppConnection): AppOwner {
  const kept = owners.get(store);
  if (kept === undefined) {
    const owner = createOwner(store, connection);
    owners.set(store, { connection, owner });
    return owner;
  }
  const { origins, fetchImpl } = kept.connection;
  if (origins.http !== connection.origins.http || origins.ws !== connection.origins.ws || fetchImpl !== connection.fetchImpl) {
    throw new Error("appOwnerFor: this session store already has an owner with other origins or another fetch");
  }
  return kept.owner;
}
