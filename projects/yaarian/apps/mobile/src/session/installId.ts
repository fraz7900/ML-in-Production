import { InstallId } from "@yaarian/shared";

const UUID_BYTES = 16;
const HEX_RADIX = 16;
const BYTE_RANGE = 256;

/** Random bytes from the platform CSPRNG when it exists, else `Math.random` (the id is not a secret). */
export function defaultRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  const cryptoApi = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto;
  if (cryptoApi?.getRandomValues !== undefined) return cryptoApi.getRandomValues(bytes);
  return bytes.map(() => Math.floor(Math.random() * BYTE_RANGE));
}

/** A random UUID v4. NOT a hardware or advertising id; it only identifies this install to the server. */
export function generateInstallId(randomBytes: (length: number) => Uint8Array = defaultRandomBytes): InstallId {
  const bytes = Uint8Array.from(randomBytes(UUID_BYTES));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // RFC 4122 variant
  const hex = Array.from(bytes, (byte) => byte.toString(HEX_RADIX).padStart(2, "0")).join("");
  const uuid = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join("-");
  return InstallId.parse(uuid);
}
