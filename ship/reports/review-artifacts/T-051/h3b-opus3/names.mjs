// What does the shipped door write about a handshake or a request on port 80, for every kind of name I could think of?
// Usage: node data/h3b-review3/names.mjs <internal|real> [old]
//   internal: `tls internal`, as the try-out runs it.
//   real: DOOR_TLS empty, as on a real machine; the one added line names an issuer on a closed port of this computer.
//   old: with the rule for `error` as it was at 61ede16aa (the control: must show names).
// Exit 1: a row holds the caller's address or a marked value.
import { readFileSync, writeFileSync } from "node:fs";
import { CALLER, SHIPPED, at, compose, end, log, over, plain, shake, sleep, start } from "./door.mjs";

const mode = process.argv[2] ?? "internal";
const old = process.argv[3] === "old";
const DOMAIN = mode === "real" ? "api.example.invalid" : "door.test";
const put = (from, to, source) => {
  if (source.split(from).length !== 2) throw new Error(`not found once: ${from}`);
  return source.replace(from, () => to);
};
let settings = readFileSync(SHIPPED, "utf8");
if (mode === "real") settings = put("\tocsp_stapling off\n", "\tocsp_stapling off\n\tacme_ca http://127.0.0.1:9/directory\n", settings);
if (old) settings = put('error regexp "(?s)(identifier: |challenge token file ).*" "${1}-"', 'error regexp "identifier: .*" "identifier: -"', settings);
const caddyfile = at(`./${mode}${old ? "-old" : ""}.Caddyfile`);
writeFileSync(caddyfile, settings);

// The mark stands at the beginning, in the middle and at the end of a long name.
const long = (length) => {
  const rest = length - 18;
  return `mkname${"a".repeat(Math.floor(rest / 2))}mkname${"a".repeat(Math.ceil(rest / 2))}mkname`;
};
const controls = Array.from({ length: 32 }, (_, code) => code).concat(127);
const cases = [
  ["our name", () => shake(DOMAIN)],
  ["another name", () => shake("mkname.test")],
  ["upper case", () => shake("MKNAME.TEST")],
  ...controls.map((code) => [`control character ${code}`, () => shake(`a${String.fromCharCode(code)}mkname.test`)]),
  ["CRLF", () => shake("a\r\nmkname.test")],
  ["LF first, and three of them", () => shake("\nmkname\n\nmkname")],
  ["a line of its own that looks like a row", () => shake('a\n{"level":"error","msg":"mkname"}')],
  ["line separators beyond ASCII (UTF-8 of U+0085, U+2028)", () => shake("a\xc2\x85mkname\xe2\x80\xa8mkname")],
  ["bytes that are no UTF-8", () => shake("a\xff\xfemkname\xc0")],
  ["quotes and a backslash", () => shake('mk"na\\me","x":"mkname')],
  ["looks like our text: identifier", () => shake("identifier: mkname")],
  ["looks like our text: identifier, twice, with LF", () => shake("identifier: \nmkname identifier: mkname")],
  ["looks like our text: challenge token file", () => shake("challenge token file mkname")],
  ["looks like our text: both, upper case", () => shake("CHALLENGE TOKEN FILE mkname IDENTIFIER: mkname")],
  ["looks like what stands in its place", () => shake("${1}mkname$1")],
  ["placeholders of Caddy", () => shake("{env.DOOR_DOMAIN}mkname{http.request.host}")],
  ["slashes and dots", () => shake("../../mkname")],
  ["the caller's address", () => shake(CALLER)],
  ["the caller's address after LF", () => shake(`a\n${CALLER}`)],
  ...[249, 250, 251, 255, 256, 1_000, 3_900, 3_950, 4_000, 4_050, 4_096, 5_000, 12_000, 40_000]
    .map((length) => [`${length} letters`, () => shake(long(length))]),
  ["5000 letters with LF", () => shake(`${long(5_000)}\nmkname`)],
  ["5000 letters, looks like our text", () => shake(`identifier: ${long(5_000)}challenge token file mkname`)],
  ["port 80, challenge, 5000 letters", () => plain("/.well-known/acme-challenge/mkpath?q=mkquery", long(5_000))],
  ["port 80, challenge, another host", () => plain("/.well-known/acme-challenge/mkpath?q=mkquery", "mkname.test")],
  ["443, challenge, 5000 letters", () => over("/.well-known/acme-challenge/mkpath?q=mkquery", long(5_000), DOMAIN)],
];
// The folder of open challenges exists (as while a certificate is being fetched): the texts change at other lengths, and
// two files make the two "decoding" texts.
const folder = async () => {
  const listed = compose(["exec", "-T", "door", "find", "/data/caddy", "-maxdepth", "3"]).out;
  console.log(`storage before: ${listed.split("\n").filter(Boolean).join(" ")}`);
  const issuers = mode === "real" ? ["127.0.0.1-9-directory", "127.0.0.19-directory", "127.0.0.1-directory"]
    : ["local", "acme-v02.api.letsencrypt.org-directory"];
  for (const issuer of issuers) {
    const path = `/data/caddy/acme/${issuer}/challenge_tokens`;
    const got = compose(["exec", "-T", "door", "sh", "-c",
      `mkdir -p ${path} && : > ${path}/mkname-empty.test.json && echo mkname > ${path}/mkname-broken.test.json && mkdir ${path}/mkname-folder.test.json`]);
    if (got.code !== 0) throw new Error(got.err);
  }
};
const later = [
  ...[240, 249, 250, 251, 252, 255, 256, 300].map((length) => [`folder exists, ${length} letters`, () => shake(long(length))]),
  ["folder exists, 251 letters with LF", () => shake(`${long(250)}\nmkname`)],
  ["folder exists, an empty file", () => shake("mkname-empty.test")],
  ["folder exists, a broken file", () => shake("mkname-broken.test")],
  ["folder exists, a folder in place of the file", () => shake("mkname-folder.test")],
  ["folder exists, port 80, 300 letters", () => plain("/.well-known/acme-challenge/mkpath?q=mkquery", long(300))],
  ["folder exists, port 80, a broken file", () => plain("/.well-known/acme-challenge/mkpath?q=mkquery", "mkname-broken.test")],
];

const bad = (row) => row.includes(CALLER) || /mk(path|query|name)|mk\\+"na/i.test(row);
const texts = new Map();
const short = (row) => row.length > 330 ? `${row.slice(0, 330)}… (${row.length})` : row;
let failed = 0;
let rows = [];
const all = async (list) => {
  for (const [name, run] of list) {
    const said = await run();
    await sleep(150);
    const now = log().split("\n").filter(Boolean);
    const fresh = now.slice(rows.length);
    rows = now;
    // What the door does for its certificate goes on in between and is shown at the end.
    const own = fresh.filter((row) => !row.includes('"logger":"tls.obtain"') && !row.includes('"logger":"tls.issuance'));
    const found = fresh.filter(bad).length;
    failed += found;
    console.log(`${found ? "FAIL" : "ok  "} ${name}: ${said}; ${own.length} rows, ${found} name the caller or what it asked`);
    for (const row of own) {
      const text = row.replace(/"ts":[0-9.e+]+,/, "");
      texts.set(text, (texts.get(text) ?? 0) + 1);
      if (bad(row)) console.log(`    ${short(row)}`);
    }
  }
};
try {
  await start({ caddyfile, tls: mode === "real" ? "" : "tls internal", domain: DOMAIN });
  await sleep(2_000);
  rows = log().split("\n").filter(Boolean);
  await all(cases);
  await folder();
  await all(later);
  console.log("--- the different rows about what was asked, and how often");
  for (const [text, count] of texts) console.log(`${count}x ${short(text)}`);
  console.log("--- rows about the door's own certificate (the first 6 with an error)");
  for (const row of rows.filter((one) => /"error"/.test(one) && !one.includes("tls-alpn challenge")).slice(0, 6)) console.log(row.slice(0, 700));
  console.log(`--- ${rows.length} rows in all, ${rows.filter(bad).length} name the caller or what it asked`);
} finally {
  end();
}
process.exit(failed === 0 ? 0 : 1);
