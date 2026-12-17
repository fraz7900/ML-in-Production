import type { ClientVersion, TermsVersion } from "@yaarian/shared";

/** Must equal `expo.version` in app.json (a test enforces it). Plain MAJOR.MINOR.PATCH, no build or OS data. */
export const APP_VERSION: ClientVersion = "0.1.0";

/** Publication date of the terms the user accepts. ASSUMED placeholder until the terms are published. */
export const CURRENT_TERMS_VERSION: TermsVersion = "2026-12-16";

/** Backend origin; set EXPO_PUBLIC_API_URL per build. Defaults to the local dev backend. */
export const API_BASE_URL: string = process.env.EXPO_PUBLIC_API_URL ?? "http://127.0.0.1:3000";
