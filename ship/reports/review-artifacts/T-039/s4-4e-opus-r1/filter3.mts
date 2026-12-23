// S4.4e review: my own list for the Metro file and the screen filter, and the time for very long lines.
// Usage, from the root of the work folder:
//   node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/s4-4e-opus-r1/filter3.mts
import { join } from "node:path";
const { filterLogLine, sanitizeText } = await import(join(import.meta.dirname, "../../projects/yaarian/scripts/phone-test-filter.ts"));
const E = "\u001b";
const cases: Array<[string, string, string[]]> = [
  // colour codes that are not "ESC [ numbers m"
  ["osc 8 link", `${E}]8;;file:///home/someone/x${E}\\text${E}]8;;${E}\\`, ["someone"]],
  ["cursor code before a handle", `${E}[2K${E}[1G@alice_user`, ["alice_user"]],
  ["private mode code before a handle", `${E}[?25l@alice_user`, ["alice_user"]],
  ["colon colour code", `${E}[38:5:12m@alice_user`, ["alice_user"]],
  ["escaped colour text", "\\u001b[32m@alice_user\\u001b[39m", ["alice_user"]],
  ["escaped colour text, mac", "\\x1b[32maa:bb:cc:dd:ee:ff\\x1b[39m", ["dd:ee:ff"]],
  // addresses
  ["ipv6 + port + dot", "at 2001:db8:1:2:1c2d:3eff:fe4a:5b6c:8081.", ["5b6c"]],
  ["ipv6 + port + path", "http://2001:db8:1:2:1c2d:3eff:fe4a:5b6c:8081/status", ["5b6c"]],
  ["ipv6 after a hex word, with port", "remote:2001:db8:1:2:1c2d:3eff:fe4a:5b6c:8081", ["5b6c"]],
  ["ipv6 node with local", "connect EHOSTUNREACH 2001:db8:1:2:1c2d:3eff:fe4a:5b6c:443 - Local (2001:db8:1:2:aaaa:bbbb:cccc:dddd:50123)", ["5b6c", "dddd"]],
  ["ipv6 short + hex word before", "face:fe80::1c2d:3eff", ["1c2d"]],
  ["ipv6 encoded", "host=2001%3Adb8%3A1%3A2%3A1c2d%3A3eff%3Afe4a%3A5b6c", ["5b6c"]],
  ["ipv4 encoded url", "?url=http%3A%2F%2F192.168.1.42%3A8081", ["192.168.1.42"]],
  // tokens
  ["double escaped json", '{\\\\\\"access_token\\\\\\":\\\\\\"abc123def\\\\\\"}', ["abc123def"]],
  ["json with escaped line end", 'x\\naccess_token=abc123def\\ny', ["abc123def"]],
  ["url encoded token", "%26access_token%3Dabc123def%26x", ["abc123def"]],
  ["token with quote inside", `token: "abc'123def"`, ["123def"]],
  ["sid cookie long", "Cookie: sid=Zk3v9QpL2mXw7RtY8bNc", ["Zk3v9QpL2mXw7RtY8bNc"]],
  ["hex with colons fingerprint", "SHA256:AB:CD:EF:01:23:45:67:89:AB:CD", ["AB:CD:EF:01:23:45"]],
  ["uuid", "session 3f2b8c1e-9a7d-4e6f-8b2a-1c3d5e7f9a0b", ["3f2b8c1e"]],
  ["base64 with slashes, few digits", "sig qZxabcLmdefQaghi/vTrjklKdmno/WpqrsNytuv", ["qZxabcLm"]],
  ["base64 slash, all lower and digits", "sig abcd1234efgh/5678ijkl9012/mnop3456", ["abcd1234efgh"]],
  ["jwt split in three", "MifQ.sIgNaTuRe123aBcDe.fGhIjK", ["sIgNaTuRe123aBcDe"]],
  // passwords in addresses
  ["redis url", "redis://:pa55word@127.0.0.1:6379", ["pa55word"]],
  ["password with a slash", "postgres://name:pa/55word@localhost:5432/db", ["55word"]],
  ["password with @", "postgres://name:p@55word@localhost:5432/db", ["55word"]],
  ["password in quotes char", "postgres://name:pa'55word@localhost/db", ["55word"]],
  ["encoded address", "postgres%3A%2F%2Fname%3Apa55word%40localhost", ["pa55word"]],
  ["http basic", "http://admin:pa55word@192.168.1.4/", ["pa55word"]],
  // home paths
  ["double encoded home", "%252Fhome%252Fsomeone%252Fx", ["someone"]],
  ["home at the end of an encoded text", "dir=%2Fhome%2Fsomeone", ["someone"]],
  ["home with ~name", "~someone/x", ["someone"]],
  ["escaped slashes", "\\/home\\/someone\\/x", ["someone"]],
  ["wsl localhost", "\\\\wsl.localhost\\Ubuntu\\home\\someone\\x", ["someone"]],
  ["wsl forward", "//wsl$/Ubuntu/home/someone/x", ["someone"]],
  ["file url windows", "file:///C:/Users/someone/x", ["someone"]],
  ["windows encoded", "C%3A%5CUsers%5Csomeone%5Cx", ["someone"]],
  ["name with a space", "C:\\Users\\Some One\\x", ["One"]],
  ["home paren in name", "/home/someone(x)/y", ["someone"]],
];
let through = 0;
for (const [name, line, hidden] of cases) {
  const out = filterLogLine(line, []);
  const left = hidden.filter((h) => out?.includes(h));
  if (left.length) through++;
  console.log(`${left.length ? "THROUGH" : "ok     "} ${name}: ${JSON.stringify(out)}`);
}
console.log(`${through} of ${cases.length} let something through`);

console.log("--- should stay readable");
const readable = [
  "Error: listen EADDRINUSE: address already in use 127.0.0.1:8081",
  "    at Module._compile (node:internal/modules/cjs/loader:1554:14)",
  "    at async Promise.all (index 0)",
  "    at /repo/node_modules/@expo/cli/src/start/server/metro/MetroBundlerDevServer.ts:123:45",
  "    at Object.<anonymous> (../../node_modules/expo-modules-autolinking/build/ReactImportsPatcher.js:12:3)",
  "node_modules/@babel/plugin-transform-react-jsx-development/lib/index.js: Unexpected token, expected \",\" (12:3)",
  "Error: Cannot find module '@react-native/metro-config'",
  "Error: EMFILE: too many open files, watch",
  "TypeError: x is not a function at 12:30:45",
  "SyntaxError: apps/mobile/App.tsx: Unexpected token (12:3)",
  "Require cycle: node_modules/react-native/Libraries/Network/fetch.js -> x",
  "warning: Bundler cache is empty, rebuilding (this may take a minute)",
  "The following packages should be updated: expo@58.0.3 - expected version: ~58.0.4",
];
for (const line of readable) console.log(`${filterLogLine(line, []) === line ? "same   " : "CHANGED"} ${JSON.stringify(line)} -> ${JSON.stringify(filterLogLine(line, []))}`);

console.log("--- our own screen lines must not change");
for (const line of ["container 0123456789ab is an old one with another image. Once it is stopped, this removes only it, and nothing of the test is lost: docker rm 0123456789ab.", "A LiveKit that was not recognised as this run's is running; it was left alone. To stop it by hand: bash scripts/phone-test-livekit.sh stop"]) console.log(sanitizeText(line) === line ? "same" : `CHANGED ${sanitizeText(line)}`);

console.log("--- time for one very long line");
for (const [name, unit] of [["letters", "abcdefgh"], ["hex", "0a1b2c3d"], ["colons", "ab:cd:"], ["backslashes", "\\\\"], ["scheme", "a+b."], ["words", "abc def "]] as const) {
  for (const size of [20_000, 40_000]) {
    const line = unit.repeat(size / unit.length);
    const began = performance.now(); filterLogLine(line, ["R5CT10ABCDE"]);
    console.log(`${name} ${size}: ${Math.round(performance.now() - began)} ms`);
  }
}
