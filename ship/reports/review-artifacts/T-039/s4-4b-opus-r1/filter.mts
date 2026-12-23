// What still gets through filterLogLine / writeFilteredMetroLog. All values are invented.
// Usage from the root of the work folder:
//   node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/s4-4b-opus-r1/filter.mts
import { join } from "node:path";

const scripts = process.argv[2] ?? join(import.meta.dirname, "../../projects/yaarian/scripts");
const { filterLogLine } = await import(join(scripts, "phone-test-filter.ts"));
const E = "\u001b";
const SERIAL = "R58M12ABCDE";
// [group, line, private parts that must not survive]
const cases: Array<[string, string, string[]]> = [
  // IPv6 as Node, expo, ssh and curl print it
  ["ipv6", "connect ECONNREFUSED fe80::1c2d:3eff:fe4a:5b6c:8081 - Local (:::0)", ["fe4a:5b6c"]],
  ["ipv6", "connect ECONNREFUSED fe80::1c2d:3eff:fe4a:5b6c:17881", ["fe4a:5b6c"]],
  ["ipv6", "connect EHOSTUNREACH 2001:db8::42:17880", ["db8::42"]],
  ["ipv6", "connect ETIMEDOUT 2001:db8:85a3:8d3:1319:8a2e:370:7348:8081", ["8a2e:370"]],
  ["ipv6", "fe80::1c2d:3eff:fe4a:5b6c: no route to host", ["fe4a:5b6c"]],
  ["ipv6", "node:2001:db8:85a3:8d3:1319:8a2e:370:7348 answered", ["8a2e:370"]],
  ["ipv6", "address: '2001:db8:85a3:8d3:1319:8a2e:370:7348', family: 'IPv6'", ["8a2e:370"]],
  ["ipv6", "inet6 fe80::1c2d:3eff:fe4a:5b6c/64 scope link", ["fe4a:5b6c"]],
  ["ipv6", "on fe80::1c2d:3eff:fe4a:5b6c%wlan0", ["fe4a:5b6c"]],
  ["ipv6", "remote ::ffff:192.168.1.42", ["192.168.1.42"]],
  // IPv4
  ["ipv4", "Metro waiting on exp+yaarian://expo-development-client/?url=http%3A%2F%2F192.168.1.42%3A8081", ["192.168.1.42"]],
  ["ipv4", "Metro waiting on exp://192.168.1.42:8081", ["192.168.1.42"]],
  ["ipv4", "GET /status?ip=%20192.168.1.42", ["192.168.1.42"]],
  ["ipv4", "host ip-192-168-1-42.local", ["192-168-1-42"]],
  ["ipv4", `${E}[36mhttp://192.168.1.42:8081${E}[39m`, ["192.168.1.42"]],
  // MAC and Bluetooth
  ["mac", "BT aa:bb:cc:dd:ee:ff bonded", ["cc:dd:ee"]],
  ["mac", `${E}[32maa:bb:cc:dd:ee:ff${E}[39m bonded`, ["cc:dd:ee"]],
  ["mac", "hci0/dev_AA_BB_CC_DD_EE_FF", ["CC_DD"]],
  ["mac", "bssid=aabbccddeeff", ["aabbccddeeff"]],
  ["bt", "Bluetooth headset connected: Fraz's Buds", ["Fraz"]],
  ["bt", "name: 'WH-1000XM4 Anna'", ["Anna"]],
  ["bt", "Sam’s Galaxy S21", ["Sam"]],
  ["bt", "Galaxy von Anna", ["Anna"]],
  // tokens and keys with their values, short values so that the long-word rule does not help
  ["token", '{"access_token":"tokvalue1"}', ["tokvalue1"]],
  ["token", '"body":"{\\"access_token\\":\\"tokvalue1\\"}"', ["tokvalue1"]],
  ["token", '"body":"{\\"sessionToken\\":\\"tokvalue1\\",\\"handle\\":\\"alice_user\\"}"', ["tokvalue1", "alice_user"]],
  ["token", `{ sessionToken: ${E}[32m'tokvalue1'${E}[39m, handle: ${E}[32m'alice_user'${E}[39m }`, ["tokvalue1", "alice_user"]],
  ["token", `sessionToken${E}[39m: tokvalue1`, ["tokvalue1"]],
  ["token", "token tokvalue1", ["tokvalue1"]],
  ["token", "Authorization: ApiKey tokvalue1", ["tokvalue1"]],
  ["token", "Authorization: Bearer tokvalue1", ["tokvalue1"]],
  ["token", "'authorization': [ 'Bearer tokvalue1' ]", ["tokvalue1"]],
  ["token", "Cookie: sid=tokvalue1", ["tokvalue1"]],
  ["token", "Sec-WebSocket-Protocol: yaarian.v1, tokvalue1", ["tokvalue1"]],
  ["token", "wss://h/rtc?access_token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln", ["c2ln", "eyJ"]],
  ["token", "access_token%3Dtokvalue1%26x", ["tokvalue1"]],
  ["token", "access_token%253Dtokvalue1", ["tokvalue1"]],
  ["token", 'password: "my long pass"', ["long pass"]],
  ["token", "postgresql://yaarian:pwvalue1@localhost:5432/x", ["pwvalue1"]],
  ["token", "redis://:pwvalue1@127.0.0.1:6379", ["pwvalue1"]],
  ["token", "--keys devkey: pwvalue1", ["pwvalue1"]],
  ["token", "API_KEY=tokvalue1 LIVEKIT_API_SECRET=tokvalue2", ["tokvalue1", "tokvalue2"]],
  // long random words
  ["random", "k 4fGh7/Kp2Lm9+Qr5/Tv8Wx1Yz3Ab/6Cd0Ef=", ["4fGh7", "Kp2Lm9"]],
  ["random", "id 550e8400-e29b-41d4-a716-446655440000", ["550e8400"]],
  ["random", "k Zq8fLm2Xv9Rt4Kp7Wd3N", ["Zq8f"]],
  // handles, names, account
  ["handle", "from @alice_user.", ["alice_user"]],
  ["handle", `${E}[32m@alice_user${E}[39m joined`, ["alice_user"]],
  ["handle", "username=alice_user", ["alice_user"]],
  ["handle", "owner anna@laptop", ["anna"]],
  // home paths
  ["path", "at Object.<anonymous> (/home/someone/p/index.js:1:1)", ["someone"]],
  ["path", "file:///home/someone/p/index.js", ["someone"]],
  ["path", "url=file%3A%2F%2F%2Fhome%2Fsomeone%2Fp", ["someone"]],
  ["path", '{"cwd":"C:\\\\Users\\\\Someone\\\\p"}', ["Someone"]],
  ["path", "\\\\wsl.localhost\\Ubuntu\\home\\someone\\p", ["someone"]],
  ["path", "C:\\Users\\Some One\\p", ["Some", "One"]],
  ["path", "C:/Users/Someone/p", ["Someone"]],
  ["path", "/mnt/c/Users/Someone/p", ["Someone"]],
  ["path", "/tmp/someone-cache/metro", ["someone"]],
  // serials
  ["serial", `adb: device '${SERIAL.toLowerCase()}' not found`, [SERIAL.toLowerCase()]],
  ["serial", `adb-${SERIAL}-x1Yz._adb-tls-connect._tcp`, [SERIAL]],
  ["serial", "device 'ZY22ABCDEF' not found", ["ZY22ABCDEF"]],
  ["device", "Opening on Pixel_7_API_34", ["Pixel_7"]],
  ["device", "Opening exp://127.0.0.1:8081 on SM-G991B", ["G991B"]],
  ["device", "Opening on samsung SM_G991B", ["G991B"]],
  // must stay readable
  ["keep", "Error: listen EADDRINUSE: address already in use :::8081", []],
  ["keep", "Unable to resolve \"@livekit/react-native\" from \"src/calls/Room.tsx\"", []],
  ["keep", "UnableToResolveError: Unable to resolve module ./x", []],
  ["keep", "CommandError: \"apps/mobile\" has no expo package", []],
  ["keep", "    at Server.setupListenHandle [as _listen2] (node:net:1908:16)", []],
  ["keep", "    at DependencyGraph.resolveDependency (node_modules/metro/src/node-haste/DependencyGraph.js:252:43)", []],
  ["keep", "Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'expo'", []],
];
let last = "";
for (const [group, line, hidden] of cases) {
  if (group !== last) { console.log(`\n== ${group}`); last = group; }
  const out: string | null = filterLogLine(line, [SERIAL]);
  const through = hidden.filter((h) => out !== null && out.includes(h));
  const mark = hidden.length === 0 ? (out === null ? "DROPPED" : out === line ? "same   " : "changed") : out === null ? "dropped" : through.length ? "THROUGH" : "clean  ";
  console.log(`${mark} ${JSON.stringify(line)}${out === null ? "" : `\n          -> ${JSON.stringify(out)}`}`);
}

console.log("\n== time for one long line");
for (const [what, text] of [
  ["hex, 50 kB", "a1b2c3d4".repeat(6_250)], ["hex, 100 kB", "a1b2c3d4".repeat(12_500)],
  ["letters, 100 kB", "abcdefgh".repeat(12_500)], ["words, 100 kB", "const a = 1; ".repeat(7_700)],
] as const) {
  const t = performance.now(); filterLogLine(text, [SERIAL]);
  console.log(`${what}: ${Math.round(performance.now() - t)} ms`);
}
