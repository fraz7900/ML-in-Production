import { RegisterRequest, type InstallId } from "@yaarian/shared";

import type { ApiErrorCode } from "../api/errors";
import { APP_VERSION, CURRENT_TERMS_VERSION } from "../config";
import { BARRED_PHONE_TEXT, HANDLE_TAKEN_TEXT, TOO_MANY_TEXT } from "./accountTexts";
import { CONTACT_ADDRESS } from "./suspendedTexts";

export const HANDLE_ADVICE = "Pick a nickname. Don't use your real name.";
export const ADULT_DECLARATION = "I confirm that I am 18 or older";
export const TERMS_ACCEPTANCE = "I accept the terms of service";

/**
 * The words for a refused registration, or null where the app's ordinary words fit (also no answer: sending
 * it again is safe on the server). `code` is the failure's `ApiError` code.
 */
export function registerErrorText(code: ApiErrorCode, contact: string | null = CONTACT_ADDRESS): string | null {
  if (code === "conflict") return HANDLE_TAKEN_TEXT;
  if (code === "rate_limited") return TOO_MANY_TEXT;
  if (code !== "suspended") return null;
  return contact === null ? BARRED_PHONE_TEXT : `${BARRED_PHONE_TEXT} If you think this is a mistake, write to ${contact}.`;
}

export interface RegisterForm {
  handle: string;
  declaredAdult: boolean;
  acceptedTerms: boolean;
}

export const EMPTY_REGISTER_FORM: RegisterForm = { handle: "", declaredAdult: false, acceptedTerms: false };

export type RegisterBlocker = "handle" | "adult" | "terms";

/** What still stops the user from continuing; empty means the form can be submitted. */
export function registerBlockers(form: RegisterForm): readonly RegisterBlocker[] {
  const blockers: RegisterBlocker[] = [];
  if (!RegisterRequest.shape.handle.safeParse(form.handle).success) blockers.push("handle");
  if (!form.declaredAdult) blockers.push("adult");
  if (!form.acceptedTerms) blockers.push("terms");
  return blockers;
}

/** The 18+ gate: the request is only ever built when the user declared adulthood (literal `true`). */
export function buildRegisterRequest(form: RegisterForm, installId: InstallId): RegisterRequest | null {
  if (registerBlockers(form).length > 0) return null;
  return {
    installId,
    clientVersion: APP_VERSION,
    handle: form.handle,
    declaredAdult: true,
    acceptedTermsVersion: CURRENT_TERMS_VERSION,
  };
}

export function toggleAdult(form: RegisterForm, declaredAdult: boolean): RegisterForm {
  return { ...form, declaredAdult };
}
