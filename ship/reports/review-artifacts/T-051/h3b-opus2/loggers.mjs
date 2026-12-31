// What can a caller make the door write? One handshake or request after the other from 127.0.0.9, each with a marked name.
// Usage: node data/h3b-review2/loggers.mjs <Caddyfile, full path> <internal|real>
//   internal: `tls internal`, as the try-out runs it. real: DOOR_TLS empty, as on a real machine (use a *.Caddyfile of
//   variants.mjs, whose issuer is a closed port of this computer).
// Exit 1: a row holds the caller's address or a marked value.
import { CALLER, SHIPPED, compose, end, httpPort, httpsPort, log, over, plain, shake, sleep, start } from "./door.mjs";

const caddyfile = process.argv[2] ?? SHIPPED;
const mode = process.argv[3] ?? "internal";
if (mode === "real" && caddyfile === SHIPPED) throw new Error("the shipped file with real settings is not started here");
const DOMAIN = mode === "real" ? "api.example.invalid" : "door.test";
const A = "acme-tls/1";
const long = (length) => "mkname" + "a".repeat(length - 6);
const label = (length) => `mkname.${"a".repeat(60)}.${"b".repeat(60)}.${"c".repeat(60)}.`.padEnd(length, "d");
const challenge = "/.well-known/acme-challenge/mkpath?q=mkquery";
const more = "User-Agent: mkagent\r\nAuthorization: Bearer mkauthorization\r\n";

const cases = [
  ["our name", () => shake(DOMAIN, [A])],
  ["another name", () => shake("mkname.test", [A])],
  ["another name, acme first of two", () => shake("mkname.test", [A, "h2"])],
  ["another name, acme last of three", () => shake("mkname.test", ["mkproto", "h2", A])],
  ["another name, a made-up protocol", () => shake("mkname.test", ["mkproto"])],
  ["another name, no protocol", () => shake("mkname.test", [])],
  ["no name", () => shake(undefined, [A])],
  ["the caller's address as the name", () => shake(CALLER, [A])],
  ["name of 249 letters", () => shake(long(249), [A])],
  ["name of 252 letters, a well-formed one", () => shake(label(252), [A])],
  ["name of 300 letters", () => shake(long(300), [A])],
  ["name of 5000 letters", () => shake(long(5000), [A])],
  ["name with a line break", () => shake("a.test\nmkname.test", [A])],
  ["name with a carriage return", () => shake("a.test\rmkname.test", [A])],
  ["name with a zero byte", () => shake("mkname\0.test", [A])],
  ["name with quotes and a backslash", () => shake('mk"na\\me","x":"mkname', [A])],
  ["name with dots and slashes", () => shake("../../mkname", [A])],
  ["name that looks like the rule", () => shake("identifier: mkname identifier: mkname", [A])],
  ["name in letters beyond ASCII", () => shake("mkname\xff\xfe.test", [A])],
  ["port 80, challenge, our name", () => plain(challenge, DOMAIN, more)],
  ["port 80, challenge, another name", () => plain(challenge, "mkname.test", more)],
  ["port 80, challenge, an address", () => plain(challenge, CALLER, more)],
  ["port 80, challenge, a name of 300", () => plain(challenge, long(300), more)],
  ["port 80, challenge of ZeroSSL", () => plain("/.well-known/pki-validation/mkpath.txt", "mkname.test", more)],
  ["port 80, two hosts", () => plain("/", "mkname.test", "Host: mkname.test\r\n")],
  ["443, challenge, our name", () => over(challenge, `${DOMAIN}:${httpsPort}`, DOMAIN, more)],
  ["443, challenge, another host", () => over(challenge, "mkname.test", DOMAIN, more)],
  ["443, challenge, a host of 300", () => over(challenge, long(300), DOMAIN, more)],
  ["a wrong path", () => over("/mkpath", DOMAIN, DOMAIN, more)],
  // With a challenge that is really open (its file lies in the storage), the door answers and notes that too.
  ...(mode === "real" ? [
    ["an open challenge: handshake, our name", () => { openChallenge(); return shake(DOMAIN, [A]); }],
    ["an open challenge: port 80, our name", () => plain("/.well-known/acme-challenge/tok123?q=mkquery", DOMAIN, more)],
    ["an open challenge: port 80, a wrong token", () => plain(challenge, DOMAIN, more)],
  ] : []),
];
function openChallenge() {
  const file = JSON.stringify({ type: "http-01", url: "http://127.0.0.1:9/chall", status: "pending", token: "tok123",
    keyAuthorization: "tok123.thumb", identifier: { type: "dns", value: DOMAIN } });
  // The folder's name is made from the issuer's address; each way it may be written gets the file.
  for (const issuer of ["127.0.0.1-9-directory", "127.0.0.19-directory", "127.0.0.1_9-directory", "127.0.0.1-directory"]) {
    const folder = `/data/caddy/acme/${issuer}/challenge_tokens`;
    const got = compose(["exec", "-T", "door", "sh", "-c", `mkdir -p ${folder} && cat > ${folder}/${DOMAIN}.json`], file);
    if (got.code !== 0) throw new Error(got.err);
  }
}

const bad = (row) => row.includes(CALLER) || /mk(path|query|agent|authorization|name|proto)|mk\\"na/i.test(row);
const short = (row) => row.length > 420 ? `${row.slice(0, 420)}… (${row.length})` : row;
let failed = 0;
try {
  await start({ caddyfile, tls: mode === "real" ? "" : "tls internal", domain: DOMAIN });
  await sleep(mode === "real" ? 3_000 : 1_000);
  console.log(`${mode}, ${caddyfile.split("/").slice(-1)[0]}, ports ${httpPort} ${httpsPort}`);
  let rows = log().split("\n").filter(Boolean);
  console.log(`--- ${rows.length} rows before the first case`);
  for (const row of rows) console.log(`    ${short(row)}`);
  for (const [name, run] of cases) {
    const said = await run();
    await sleep(250);
    const now = log().split("\n").filter(Boolean);
    const fresh = now.slice(rows.length);
    rows = now;
    const found = fresh.filter(bad).length;
    failed += found;
    console.log(`${found ? "FAIL" : "ok  "} ${name}: ${said}; ${fresh.length} rows, ${found} of them name the caller or what it asked`);
    for (const row of fresh) console.log(`    ${short(row)}`);
  }
  console.log(`in all: ${rows.filter(bad).length} rows that name the caller or what it asked`);
  if (mode === "real") console.log(compose(["exec", "-T", "door", "find", "/data", "-maxdepth", "5"]).out);
} finally {
  end();
}
process.exit(failed === 0 ? 0 : 1);
