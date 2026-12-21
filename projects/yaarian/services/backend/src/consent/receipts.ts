import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

import { CallConsentOffer, CONSENT_RECEIPT_TTL_SECONDS, type CallConsentState } from "@yaarian/shared";

// An M1 process keeps one volatile key. Restart discards outstanding offers, while confirmations live in Postgres.
const key = randomBytes(32);
const purpose = Buffer.from("yaarian.call-consent.confirm.v1");
const prefix = "cr1_";
const nonceLength = 12;
const tagLength = 16;
const recordLength = 256 - nonceLength - tagLength;

// A receipt for an era is sealed under a key derived from the process key and that era, so one era's receipts never open
// under another's (W4). Without an era (v1 and v2) the process key is used unchanged.
function keyFor(era?: number): Buffer {
  return era === undefined ? key : Buffer.from(hkdfSync("sha256", key, Buffer.alloc(0), `yaarian.call-consent.era.${era}`, 32));
}

type ReceiptRecord = [viewer: string, friendship: string, value: number, generation: string, expiresAt: number];

export function consentValue({ mine, mutual, warmedUp }: CallConsentState): number {
  return Number(mine) + 2 * Number(mutual) + 4 * Number(warmedUp);
}

// `issuedAt` is the wall-clock time the TTL counts from: the route passes the request's arrival (W5: expiry t+60 s regardless
// of lock wait), a dispatch passes none and counts from now.
export function issueOffer(state: CallConsentState, viewer: string, generation: string, era?: number,
  issuedAt = Date.now()): CallConsentOffer {
  const record: ReceiptRecord = [viewer, state.friendshipId, consentValue(state), generation,
    issuedAt + CONSENT_RECEIPT_TTL_SECONDS * 1000];
  const serialized = Buffer.from(JSON.stringify(record));
  if (serialized.length > recordLength) throw new Error("consent_receipt_record_too_large");
  const padded = Buffer.alloc(recordLength);
  serialized.copy(padded);

  const nonce = randomBytes(nonceLength);
  const cipher = createCipheriv("aes-256-gcm", keyFor(era), nonce, { authTagLength: tagLength });
  cipher.setAAD(purpose);
  const ciphertext = Buffer.concat([cipher.update(padded), cipher.final()]);
  const receipt = prefix + Buffer.concat([nonce, cipher.getAuthTag(), ciphertext]).toString("base64url");
  const { friendshipId, mine, mutual, warmedUp } = state;
  return CallConsentOffer.parse({ friendshipId, mine, mutual, warmedUp, receipt });
}

export function openReceipt(receipt: string, viewer: string, friendship: string, era?: number) {
  const packed = Buffer.from(receipt.slice(prefix.length), "base64url");
  try {
    const payloadOffset = nonceLength + tagLength;
    const cipher = createDecipheriv("aes-256-gcm", keyFor(era), packed.subarray(0, nonceLength), { authTagLength: tagLength });
    cipher.setAAD(purpose);
    cipher.setAuthTag(packed.subarray(nonceLength, payloadOffset));
    const record = Buffer.concat([cipher.update(packed.subarray(payloadOffset)), cipher.final()]);
    const end = record.indexOf(0);
    const [account, id, value, generation, expiresAt] =
      JSON.parse(record.toString("utf8", 0, end < 0 ? record.length : end)) as ReceiptRecord;
    if (account === viewer && id === friendship) return { value, generation, expiresAt };
  } catch {
    // Authentication failures are deliberately indistinguishable from a receipt for another binding.
  }
  return undefined;
}
