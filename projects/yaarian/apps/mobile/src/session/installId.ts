import { InstallId } from "@yaarian/shared";

const UUID_BYTES = 16;
const HEX_RADIX = 16;

/** The runtime has no cryptographically secure source, so no install id can be made (there is no fallback). */
export class InstallIdUnavailableError extends Error {
  constructor() {
    super("This device cannot create a secure install id");
    this.name = "InstallIdUnavailableError";
  }
}

interface SecureCrypto {
  randomUUID?: () => string;
  getRandomValues?: (array: Uint8Array) => Uint8Array;
}

function platformCrypto(): SecureCrypto | null {
  return (globalThis as { crypto?: SecureCrypto }).crypto ?? null;
}

/**
 * A UUID v4 install id from the platform CSPRNG ONLY: `crypto.randomUUID` or, failing that,
 * `crypto.getRandomValues`. With neither available it throws `InstallIdUnavailableError`; a weaker
 * source (such as `Math.random`) is never used. NOT a hardware or advertising id.
 */
export function generateInstallId(secureCrypto: SecureCrypto | null = platformCrypto()): InstallId {
  if (secureCrypto?.randomUUID !== undefined) return InstallId.parse(secureCrypto.randomUUID());
  if (secureCrypto === null || secureCrypto.getRandomValues === undefined) throw new InstallIdUnavailableError();
  const bytes = Uint8Array.from(secureCrypto.getRandomValues(new Uint8Array(UUID_BYTES)));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(bytes, (byte) => byte.toString(HEX_RADIX).padStart(2, "0")).join("");
  const uuid = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
  return InstallId.parse(uuid);
}
