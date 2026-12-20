// F-T-014-301 reproduction (T-014 Step 0, Opus second review, PR #77 head 2088326).
// Usage: node s0-opus-copy.mjs <path-to-projects/yaarian>
// Read-only. Shows that (1) on the reviewed base the backend has exactly one way to create a session row,
// account registration, so an existing account can never gain a second login session in M1; (2) the mobile
// app stores the bearer with expo-secure-store's default iOS accessibility class (WHEN_UNLOCKED, migratable
// by an encrypted or iCloud backup restore), so the only realistic "second phone" in M1 is a COPY of the
// same bearer; (3) under the design's digest rule (SHA-256 over domain, call id and the authenticated
// token hash) a copy gets the same digest, so both phones would receive acceptedByThisSession = true.
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2];
if (!root) {
  console.error("usage: node s0-opus-copy.mjs <projects/yaarian>");
  process.exit(2);
}

function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return walk(path);
    return /\.ts$/.test(name) && !/\.test\.ts$/.test(name) ? [path] : [];
  });
}

let failures = 0;
const check = (label, ok) => {
  console.log(`${ok ? "CONFIRMED" : "NOT CONFIRMED"}: ${label}`);
  if (!ok) failures += 1;
};

// (1) Only registration inserts a session.
const backendSrc = join(root, "services/backend/src");
const inserts = walk(backendSrc).flatMap((file) =>
  readFileSync(file, "utf8").split("\n").flatMap((line, i) =>
    /INSERT INTO sessions/i.test(line) ? [`${file.slice(root.length + 1)}:${i + 1}`] : []));
console.log("session INSERT sites:", inserts);
check("exactly one session INSERT, in auth/routes.ts (account registration)",
  inserts.length === 1 && inserts[0].startsWith("services/backend/src/auth/routes.ts"));
const authSource = readFileSync(join(backendSrc, "auth/routes.ts"), "utf8");
check("that INSERT sits in the POST /v1/accounts handler, which creates a NEW account",
  /app\.post\("\/v1\/accounts"[\s\S]*INSERT INTO accounts[\s\S]*INSERT INTO sessions/.test(authSource));

// (2) Mobile bearer storage passes no keychainAccessible option (default WHEN_UNLOCKED, not ThisDeviceOnly).
const store = readFileSync(join(root, "apps/mobile/src/session/sessionStore.ts"), "utf8");
check("sessionStore.ts calls SecureStore.setItemAsync(key, value) with no options",
  /SecureStore\.setItemAsync\(key, value\)/.test(store) && !/keychainAccessible/.test(store));

// (3) The design's digest for an original bearer and its restored copy.
const sha = (s) => createHash("sha256").update(s).digest("hex");
const tokenHash = (token) => sha(token); // auth/routes.ts:22
const acceptDigest = (callId, hash) =>
  sha(JSON.stringify(["yaarian.call.accept.v1", callId, hash])); // any unambiguous encoding
const callId = "call_00000000000000000000000000";
const original = `yr1_${"A".repeat(43)}`;
const restoredCopy = original; // keychain item restored from backup onto the new phone
const winner = acceptDigest(callId, tokenHash(original));
const copyView = acceptDigest(callId, tokenHash(restoredCopy)) === winner;
check("a restored copy of the winning bearer computes the winner's digest (both phones see true)", copyView);

process.exit(failures === 0 ? 0 : 1);
