import type { AuthController } from "../src/session/authController";

/** A renewal now, also within the hour of the last one: forgets that attempt and asks as the app does. */
export function renewAnyway(auth: AuthController, token: string): void {
  Object.assign(auth, { lastRenewAttempt: null });
  auth.checkSignIn(token);
}
