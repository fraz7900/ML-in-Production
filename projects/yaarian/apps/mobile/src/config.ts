import { canonicalLiveKitOrigin, type ClientVersion, type TermsVersion } from "@yaarian/shared";

/** Must equal `expo.version` in app.json (a test enforces it). Plain MAJOR.MINOR.PATCH, no build or OS data. */
export const APP_VERSION: ClientVersion = "0.1.0";

/** Publication date of the terms the user accepts. ASSUMED placeholder until the terms are published. */
export const CURRENT_TERMS_VERSION: TermsVersion = "2026-12-16";

/** Local backend from infra/docker-compose.yml; used ONLY when the build is a development build. */
export const DEV_BACKEND_ORIGIN = "http://127.0.0.1:3000";

export type BackendOrigins = { ok: true; http: string; ws: string } | { ok: false; reason: string };

/**
 * Validates the backend origin once. Production (`isDev` false) requires a canonical `https://` DNS origin:
 * no IP literal, no loopback or localhost, no credentials, path, query or fragment. A development build
 * additionally allows the loopback `http://` origin (and uses it when nothing is configured). The `ws(s)://`
 * event-socket origin is derived from the validated one, so a session token never travels over `ws://` in
 * production. The hostname rules are the shared LiveKit ones, applied to the `wss://` form of the origin.
 */
export function resolveBackendOrigins(raw: string | undefined, isDev: boolean): BackendOrigins {
  const configured = raw !== undefined && raw !== "" ? raw : isDev ? DEV_BACKEND_ORIGIN : undefined;
  if (configured === undefined) return { ok: false, reason: "no backend address is configured" };
  const secure = /^https:\/\//.test(configured);
  const loopbackHttp = isDev && /^http:\/\//.test(configured);
  if (!secure && !loopbackHttp) return { ok: false, reason: "the backend address must start with https://" };
  const wsForm = configured.replace(/^https?:/, secure ? "wss:" : "ws:");
  const checked = canonicalLiveKitOrigin(wsForm, { allowLocalDev: isDev });
  if ("error" in checked) return { ok: false, reason: checked.error };
  return { ok: true, http: checked.origin.replace(/^ws/, "http"), ws: checked.origin };
}

/** The origins for this build, from `EXPO_PUBLIC_API_URL` and the `__DEV__` flag. */
export function loadBackendOrigins(): BackendOrigins {
  return resolveBackendOrigins(process.env.EXPO_PUBLIC_API_URL, __DEV__);
}
