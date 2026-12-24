import { InstallId, TalkRequestCreate } from "@yaarian/shared";
import { randomUUID } from "expo-crypto";

/** The device cannot create a secure install id (the native random source failed), so there is no fallback. */
export class InstallIdUnavailableError extends Error {
  constructor() {
    super("This device cannot create a secure install id");
    this.name = "InstallIdUnavailableError";
  }
}

/**
 * A UUID v4 install id from `expo-crypto`'s native `randomUUID()` (the human-approved source, T-013). If the
 * native call throws or returns something that is not a valid install id, this throws
 * `InstallIdUnavailableError`: it never falls back to any JavaScript source (the global `crypto` helpers
 * that calling libraries may shim are not trusted). NOT a hardware or advertising id.
 */
export function generateInstallId(nativeRandomUUID: () => string = randomUUID): InstallId {
  try {
    return InstallId.parse(nativeRandomUUID());
  } catch {
    throw new InstallIdUnavailableError();
  }
}

/**
 * A new idempotency key for one practice request, from the same native source. Null when that source fails: there is
 * no fallback, and without a key nothing is sent.
 */
export function newRequestKey(nativeRandomUUID: () => string = randomUUID): string | null {
  try {
    return TalkRequestCreate.shape.idempotencyKey.parse(nativeRandomUUID());
  } catch {
    return null;
  }
}
