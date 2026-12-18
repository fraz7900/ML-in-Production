import { canonicalLiveKitOrigin, type ClientVersion, type TermsVersion } from "@yaarian/shared";

/** Must equal `expo.version` in app.json (a test enforces it). Plain MAJOR.MINOR.PATCH, no build or OS data. */
export const APP_VERSION: ClientVersion = "0.1.0";

/** Publication date of the terms the user accepts. ASSUMED placeholder until the terms are published. */
export const CURRENT_TERMS_VERSION: TermsVersion = "2026-12-16";

/** Local backend from infra/docker-compose.yml; used ONLY when the environment is development or test. */
export const DEV_BACKEND_ORIGIN = "http://127.0.0.1:3000";

export type AppEnvironment = "development" | "test" | "staging" | "production";
const ENVIRONMENTS: readonly AppEnvironment[] = ["development", "test", "staging", "production"];

/** Loopback `http://` / `ws://` is allowed ONLY here (PROJECT.md local-development rule). */
export function allowsLoopback(environment: AppEnvironment): boolean {
  return environment === "development" || environment === "test";
}

/**
 * The deployment environment from `EXPO_PUBLIC_APP_ENV` and the `__DEV__` flag. Unset means development in a
 * development build and production in a release build. A value that is not one of the four names, or a
 * release build (`isDev` false) that claims development or test, fails closed with null.
 */
export function resolveAppEnvironment(raw: string | undefined, isDev: boolean): AppEnvironment | null {
  if (raw === undefined || raw === "") return isDev ? "development" : "production";
  const named = ENVIRONMENTS.find((candidate) => candidate === raw);
  if (named === undefined) return null;
  return !isDev && allowsLoopback(named) ? null : named;
}

export type BackendOrigins = { ok: true; http: string; ws: string } | { ok: false; reason: string };

/**
 * Validates the backend origin once for a deployment environment. Staging and production require a canonical
 * `https://` DNS origin: no IP literal, no loopback or localhost, no credentials, path, query or fragment,
 * and nothing configured is an error. Development and test additionally allow the loopback `http://` origin
 * (and use it when nothing is configured). The `ws(s)://` event-socket origin is derived from the validated
 * one, so a session token never travels over `ws://` outside development and test. The hostname rules are
 * the shared LiveKit ones, applied to the `wss://` form of the origin.
 */
export function resolveBackendOrigins(raw: string | undefined, environment: AppEnvironment): BackendOrigins {
  const loopbackAllowed = allowsLoopback(environment);
  const configured = raw !== undefined && raw !== "" ? raw : loopbackAllowed ? DEV_BACKEND_ORIGIN : undefined;
  if (configured === undefined) return { ok: false, reason: "no backend address is configured" };
  const secure = /^https:\/\//.test(configured);
  const loopbackHttp = loopbackAllowed && /^http:\/\//.test(configured);
  if (!secure && !loopbackHttp) return { ok: false, reason: "the backend address must start with https://" };
  const wsForm = configured.replace(/^https?:/, secure ? "wss:" : "ws:");
  const checked = canonicalLiveKitOrigin(wsForm, { allowLocalDev: loopbackAllowed });
  if ("error" in checked) return { ok: false, reason: checked.error };
  return { ok: true, http: checked.origin.replace(/^ws/, "http"), ws: checked.origin };
}

/** The origins for this build, from `EXPO_PUBLIC_APP_ENV`, `EXPO_PUBLIC_API_URL` and the `__DEV__` flag. */
export function loadBackendOrigins(): BackendOrigins {
  const environment = resolveAppEnvironment(process.env.EXPO_PUBLIC_APP_ENV, __DEV__);
  if (environment === null) return { ok: false, reason: "the app environment is not valid for this build" };
  return resolveBackendOrigins(process.env.EXPO_PUBLIC_API_URL, environment);
}
