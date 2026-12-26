import { ApiClient } from "../api/client";
import { ScopeOwner } from "../sync/sessionScope";
import { AuthController, type SessionApi } from "./authController";
import { SessionStore } from "./sessionStore";
import { UpdateNotice } from "./updateNotice";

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
  /** "Please update Yaarian" (T-051 H12b). */
  update: UpdateNotice;
  /** "Try again": reads the saved sign-in where that failed. A rejected read has already put up the error screen. */
  retryLoad: () => void;
  /**
   * Each screen calls this as it appears: the first restores the sign-in, a later one is a return to the app, and it
   * reads again by itself a sign-in that could not be read (461).
   */
  screenShown: () => void;
}

function createOwner(store: SessionStore, { origins, fetchImpl }: AppConnection): AppOwner {
  let controller: AuthController | null = null;
  const rejected = (rejectedToken: string) => void controller?.sessionRejected(rejectedToken);
  // The catalog needs no sign-in, so the one question works for everybody.
  const update = new UpdateNotice(() => api.getCatalog());
  const api: ApiClient = new ApiClient({
    baseUrl: origins.http,
    onTooOld: () => update.refused(),
    getToken: () => controller?.token() ?? null,
    // Our server's 401 to any signed-in call ends the session at once and returns to registration.
    onUnauthorized: rejected,
    // Any other 401 signs nobody out: our server is asked itself, through the renewal.
    onForeignUnauthorized: (token) => controller?.checkSignIn(token),
    // Our server's 403 `suspended` keeps the key: the app closes what runs and says it (T-053, F-T-048-565).
    getAsked: () => controller?.currentAsked() ?? 0,
    onSuspended: (token, asked) => controller?.suspended(token, asked),
    ...(fetchImpl === undefined ? {} : { fetchImpl }),
  });
  // The session scope lives here, next to the controller, not in a screen (client-sync.md section 1).
  const scopes = new ScopeOwner(api, rejected);
  // The controller reads the answers to its own calls itself.
  const ownCalls = { onUnauthorized: () => undefined, onForeignUnauthorized: () => undefined };
  const sessionApi: SessionApi = {
    renewSession: (token, signal) => api.forSession(token, ownCalls).renewSession(signal),
    deleteSession: (token, signal) => api.forSession(token, ownCalls).deleteSession(signal),
    deleteAccount: (token, signal) => api.forSession(token, ownCalls).deleteAccount(signal),
    accountStatus: (token, signal) => api.forSession(token, ownCalls).getAccountStatus(signal),
  };
  const auth = new AuthController(store, (request, closeAccount, invitation, signal) => api.register(request, closeAccount, invitation, signal),undefined, scopes, { api: sessionApi });
  controller = auth;
  // The error's text is not logged (F-T-033-365).
  const quietly = (read: Promise<void>): void => void read.catch(() => undefined);
  const retryLoad = (): void => quietly(auth.retryLoad());
  let shown = false;
  const screenShown = (): void => {
    if (!shown) {
      shown = true;
      return quietly(auth.load());
    }
    auth.onForeground(); // reads again or renews, whichever the present state calls for
  };
  return { auth, api, scopes, update, retryLoad, screenShown };
}

const owners = new WeakMap<SessionStore, { connection: AppConnection; owner: AppOwner }>();

/** The one owner for this store. Asking with another connection is a mistake of the caller and fails. */
export function appOwnerFor(store: SessionStore, asked: AppConnection): AppOwner {
  // A copy (484): a caller that changes its own object afterwards changes neither the owner nor what is compared.
  const connection: AppConnection = { origins: { ...asked.origins }, fetchImpl: asked.fetchImpl };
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
