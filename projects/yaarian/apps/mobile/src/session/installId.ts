import { InstallId } from "@yaarian/shared";

const UUID_BYTES = 16;
const HEX_RADIX = 16;

/** The runtime has no trustworthy secure source, so no install id can be made (there is no fallback). */
export class InstallIdUnavailableError extends Error {
  constructor() {
    super("This device cannot create a secure install id");
    this.name = "InstallIdUnavailableError";
  }
}

interface SecureCrypto {
  getRandomValues?: (array: Uint8Array) => Uint8Array;
}

/** True only for a native (non-JavaScript) function: a JS shim stringifies with a body, not "[native code]". */
export function isNativeFunction(candidate: unknown): boolean {
  if (typeof candidate !== "function") return false;
  return Function.prototype.toString.call(candidate).includes("[native code]");
}

function platformCrypto(): SecureCrypto | null {
  return (globalThis as { crypto?: SecureCrypto }).crypto ?? null;
}

/**
 * A UUID v4 install id from `crypto.getRandomValues`, and ONLY when that function is native. Do NOT use
 * `crypto.randomUUID`: @livekit/react-native shims it with Math.random. With no native getRandomValues this
 * throws `InstallIdUnavailableError`; no weaker source is ever used. NOT a hardware or advertising id.
 * (T-013 will switch to expo-crypto once it is installed.)
 */
export function generateInstallId(secureCrypto: SecureCrypto | null = platformCrypto()): InstallId {
  if (secureCrypto === null || !isNativeFunction(secureCrypto.getRandomValues)) throw new InstallIdUnavailableError();
  const bytes = Uint8Array.from(secureCrypto.getRandomValues!(new Uint8Array(UUID_BYTES)));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(bytes, (byte) => byte.toString(HEX_RADIX).padStart(2, "0")).join("");
  const uuid = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
  return InstallId.parse(uuid);
}
