// S4.4b review r1x: what gets through the filter. Usage, from the root of the work folder:
//   node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/s4-4b-opus-r1x/filter2.mts
import { join } from "node:path";
import { inspect } from "node:util";
const { filterLogLine, liveKitProblem, liveKitTokenWarning, sanitizeText } = await import(join(import.meta.dirname, "../../projects/yaarian/scripts/phone-test-filter.ts"));

const E = "\u001b";
// [name, line, what must not remain]
const cases: Array<[string, string, string[]]> = [
  // addresses
  ["ipv4 url", "exp://192.168.1.42:8081", ["192.168"]],
  ["ipv4 colour", `${E}[32m192.168.1.42${E}[39m`, ["192.168"]],
  ["ipv4 dashes", "ip-192-168-1-42.lan", ["192-168-1-42"]],
  ["ipv6 short + port", "connect ECONNREFUSED fe80::1c2d:3eff:fe4a:5b6c:8081", ["1c2d"]],
  ["ipv6 full", "connect to 2a02:8108:8a40:2b50:1c2d:3eff:fe4a:5b6c now", ["2a02", "5b6c"]],
  ["ipv6 full + port, node form", "Error: connect ECONNREFUSED 2a02:8108:8a40:2b50:1c2d:3eff:fe4a:5b6c:443", ["2a02", "5b6c"]],
  ["ipv6 full after a word ending in hex", "remote:2a02:8108:8a40:2b50:1c2d:3eff:fe4a:5b6c", ["2a02", "5b6c"]],
  ["ipv6 mapped", "::ffff:192.168.1.42:5000", ["192.168"]],
  ["ipv6 zone", "fe80::1c2d:3eff:fe4a:5b6c%wlan0", ["1c2d"]],
  ["ipv6 brackets", "http://[2a02:8108:8a40:2b50:1c2d:3eff:fe4a:5b6c]:8081/x", ["2a02"]],
  // tokens
  ["bearer", "Authorization: Bearer abc123def", ["abc123def"]],
  ["bearer json", `{"Authorization":"Bearer abc123def"}`, ["abc123def"]],
  ["escaped json", `{\\"access_token\\":\\"abc123def\\"}`, ["abc123def"]],
  ["escaped json auth", `{\\"authorization\\":\\"Bearer abc123def\\"}`, ["abc123def"]],
  ["escaped json handle", `{\\"handle\\":\\"alice_user\\"}`, ["alice_user"]],
  ["node inspect", inspect({ access_token: "abc123def", handle: "alice_user" }), ["abc123def", "alice_user"]],
  ["node inspect, colours", inspect({ access_token: "abc123def", handle: "alice_user" }, { colors: true }), ["abc123def", "alice_user"]],
  ["node header list", inspect(["authorization", "Bearer abc123def"]), ["abc123def"]],
  ["node raw header list", inspect(["x-api-key", "abc123def"]), ["abc123def"]],
  ["flag", "--token abc123def", ["abc123def"]],
  ["token word", "using token abc123def", ["abc123def"]],
  ["colour bearer", `${E}[33mBearer abc123def${E}[39m`, ["abc123def"]],
  ["cookie", "Cookie: sid=abc123def", ["abc123def"]],
  ["password two words", `"password": "correct horse"`, ["horse"]],
  ["postgres url", "postgres://yaarian:hunter2pw@localhost:5432/yaarian", ["hunter2pw"]],
  ["postgres url ip", "postgres://yaarian:hunter2pw@127.0.0.1:5432/yaarian", ["hunter2pw"]],
  ["jwt", "x eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhYmMifQ.sIgNaTuRe123 y", ["sIgNaTuRe123"]],
  ["jwt tail on the next line", "MifQ.sIgNaTuRe123", ["sIgNaTuRe123"]],
  ["base64 with slashes", "key aB3xY9kLmN0/pQ7rStUvWx1/yZ2aBcDeFg4=", ["aB3xY9kLmN0", "yZ2aBcDeFg4"]],
  ["long word with dots", "key aB3xY9kLmN0.pQ7rStUvWx1.yZ2aBcDeFg4", ["aB3xY9kLmN0"]],
  ["livekit keys", "--keys devkey: secret", ["devkey", ": secret"]],
  // people and phones
  ["handle", "hello @alice_user.", ["alice_user"]],
  ["handle colour", `${E}[1m@alice_user${E}[22m`, ["alice_user"]],
  ["serial lower", "device r5ct10abcde offline", ["r5ct10abcde"]],
  ["mac", "aa:bb:cc:dd:ee:ff", ["aa:bb:cc"]],
  ["mac colour", `${E}[32maa:bb:cc:dd:ee:ff${E}[39m`, ["aa:bb:cc"]],
  ["mac bluez", "dev_AA_BB_CC_DD_EE_FF", ["AA_BB_CC"]],
  ["adb devices -l", "R5CT99ZZZZZ device usb:1-1 product:o1sxeea model:SM_G991B device:o1s transport_id:3", ["o1sxeea", "SM_G991B", "o1s "]],
  ["expo device", "› Opening on Pixel_7_API_34", ["Pixel_7"]],
  ["galaxy colour", `${E}[36mGalaxy S23${E}[39m`, ["Galaxy S23"]],
  ["buds", "Fraz's Galaxy Buds2", ["Fraz", "Buds2"]],
  ["buds curly", "Fraz’s Buds", ["Fraz"]],
  // paths
  ["home", "at /home/fraz79/projects/app.tsx:3:4", ["fraz79"]],
  ["home file url", "file:///home/fraz79/x.js", ["fraz79"]],
  ["home paren", "at f (/home/fraz79/app/(tabs)/index.tsx)", ["fraz79"]],
  ["home encoded", "bundle?dir=%2Fhome%2Ffraz79%2Fapp", ["fraz79"]],
  ["windows", "C:\\Users\\Fraz\\x", ["Fraz"]],
  ["windows escaped", "\"C:\\\\Users\\\\Fraz\\\\x\"", ["Fraz"]],
  ["windows slashes", "C:/Users/Fraz/x", ["Fraz"]],
  ["wsl share", "\\\\wsl$\\Ubuntu\\home\\fraz79\\x", ["fraz79"]],
  ["mnt", "/mnt/c/Users/Fraz/x", ["Fraz"]],
];
let leaks = 0;
for (const [name, line, hidden] of cases) {
  const out = filterLogLine(line, ["R5CT10ABCDE"]);
  const left = hidden.filter((h) => out?.includes(h));
  if (left.length) leaks++;
  console.log(`${left.length ? "THROUGH" : "ok     "} ${name}: ${JSON.stringify(out)}`);
}
console.log(`${leaks} of ${cases.length} let something through\n--- lines that should stay readable`);
for (const l of ["Error: Unable to resolve module @livekit/react-native from App.tsx", "CommandError: Port 8081 is being used by another process", "Starting Metro Bundler", "Waiting on http://localhost:8081", "Error: Cannot find module 'babel-preset-expo'", "error: device product: missing", "ReferenceError: SHA-1 for file is not computed", "TypeError: Cannot read properties of undefined (reading 'transformFile')", "    at ModuleLoader.moduleStrategy (node:internal/modules/esm/translators:152:18)", "ERR_MODULE_NOT_FOUND react-native-worklets-core@1.2.3"]) console.log(`${JSON.stringify(l)} -> ${JSON.stringify(filterLogLine(l, []))}`);

console.log("--- what reaches the screen from every ERROR sentence of the script");
const { readFileSync } = await import("node:fs");
const sh = readFileSync(join(import.meta.dirname, "../../projects/yaarian/scripts/phone-test-livekit.sh"), "utf8");
for (const m of sh.matchAll(/fail "((?:[^"\\]|\\.)*)"/g)) {
  const text = m[1]!.replace(/\$\{(?:cid|2):0:12\}/g, "0123456789ab").replace(/\$\{port\}/g, "17880").replace(/\$\{PROJECT_NAME\}/g, "yaarian-phone-test").replace(/\$\{LOCK_WAIT_SECONDS\}/g, "100").replace(/\$\{OWNER_FILE\}/g, "/tmp/yaarian-phone-test-livekit.lock.owner").replace(/\$\{LOCK_FILE\}/g, "/tmp/yaarian-phone-test-livekit.lock").replace(/\$\{\w+\}/g, "/home/x/y");
  const p = liveKitProblem({ ok: false, code: 1, stdout: "", stderr: `ERROR: ${text}\n` });
  console.log(`${p ? "known  " : "UNKNOWN"} ${text}\n          -> ${p ? `${p.line}. ${p.wayOut}` : "null"}`);
}
console.log("--- foreign text in the script's output");
for (const s of ["ERROR: Could not list running containers 10.0.0.1 eyJabcdefghijklmnop", "ERROR: Host port 127.0.0.1:17880 is already taken; /home/x SERIAL", "ERROR: Could not inspect container 0123456789abcdef secret", "Error response: ERROR: Expected at most 1 running @bob"]) console.log(JSON.stringify(liveKitProblem({ ok: false, code: 1, stdout: "", stderr: s })));
console.log(JSON.stringify(liveKitTokenWarning({ ok: true, code: 0, stdout: "", stderr: "WARNING: x 10.1.1.1 token eyJabc @bob" })), JSON.stringify(liveKitTokenWarning({ ok: true, code: 0, stdout: "", stderr: "WARNING: saved log contains 7 line(s) matching a token — do not share this file: /home/x" })));
console.log("own sentences:", sanitizeText("Step 8: WARNING: the saved LiveKit log in data/ holds 3 line(s) with a token; do not share it."));
