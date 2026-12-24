import assert from "node:assert/strict";
import { isIP } from "node:net";

import { UtcTimestamp } from "@yaarian/shared";

const privateKeys = new Set([
  "ip", "ipaddress", "device", "deviceid", "installid", "lat", "lon", "latitude", "longitude",
  "location", "useragent", "email", "phone", "phonenumber",
  "realname", "devicemodel", "timezone",
]);
const email = /[\w.+-]+@[\w.-]+\.[a-z]{2,}/i;
const phone = /(?<![a-z\d])\+?(?:\(\d{2,4}\)|\d)(?:[ ().-]*\d){6,14}(?![a-z\d])/i;
const ipv4Candidates = /(?<!\d)\d{1,3}(?:\.\d{1,3}){3}(?!\d)/g;

function hasIPv6(text: string): boolean {
  for (const run of text.match(/[0-9a-f:.]+/gi) ?? []) {
    if (!run.includes(":")) continue;
    for (let start = 0; start < run.length; start++) {
      if (start > 0 && !/[.:]/.test(run[start - 1]!)) continue;
      // An uncompressed IPv6 address with a dotted IPv4 tail has at most 45 characters.
      for (let end = Math.min(run.length, start + 45); end >= start + 2; end--) {
        if (end < run.length && !/[.:]/.test(run[end]!)) continue;
        if (isIP(run.slice(start, end)) === 6) return true;
      }
    }
  }
  return false;
}

export function assertPrivate(value: unknown, label: string): void {
  if (typeof value === "string") {
    // Time-of-day components can also be hex groups. Only exempt a complete UTC timestamp.
    if (UtcTimestamp.safeParse(value).success) return;
    const hasIp = (value.match(ipv4Candidates) ?? []).some((candidate) => isIP(candidate) === 4) || hasIPv6(value);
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
