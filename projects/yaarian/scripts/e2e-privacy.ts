import assert from "node:assert/strict";
import { isIP } from "node:net";

import { UtcTimestamp } from "@yaarian/shared";

const privateKeys = new Set([
  "ip", "ipaddress", "device", "deviceid", "installid", "lat", "lon", "latitude", "longitude",
  "location", "useragent", "email", "phone", "phonenumber",
]);
const email = /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i;
const phone = /(?<![\w])\+?(?:\(\d{2,4}\)|\d)(?:[ ().-]*\d){6,14}(?![\w])/;
const ipv4Candidates = /(?<!\d)\d{1,3}(?:\.\d{1,3}){3}(?!\d)/g;
const ipCandidates = /[0-9a-f:.]*[.:][0-9a-f:.]+/gi;

export function assertPrivate(value: unknown, label: string): void {
  if (typeof value === "string") {
    // Time-of-day components can also be hex groups. Only exempt a complete UTC timestamp.
    if (UtcTimestamp.safeParse(value).success) return;
    const hasIp = (value.match(ipv4Candidates) ?? []).some((candidate) => isIP(candidate) === 4)
      || (value.match(ipCandidates) ?? []).some((candidate) => isIP(candidate.replace(/\.$/, "")) === 6);
    assert(!hasIp, `${label}: contains an IP literal`);
    assert(!email.test(value), `${label}: contains an email address`);
    assert(!phone.test(value), `${label}: contains a phone-like value`);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) assertPrivate(item, label);
    return;
  }
  if (value !== null && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      assert(!privateKeys.has(key.toLowerCase().replace(/[-_]/g, "")), `${label}: contains a private field`);
      assertPrivate(key, label);
      assertPrivate(item, label);
    }
  }
}
