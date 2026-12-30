// Ways of writing a request, byte for byte: what does the door answer, and what reaches the stand-in?
import { connect as h2 } from "node:http2";
import { answers, CALLER, compose, end, HOST, httpPort, log, raw, secure, seen, sleep, start } from "./door.mjs";

const R = "\r\n";
const get = (target, more = [], method = "GET", host = `Host: ${HOST}`) =>
  [`${method} ${target} HTTP/1.1`, ...(host ? [host] : []), "Connection: close", ...more, "", ""].join(R);
const first = (text) => text.split(R)[0] || "(nothing)";
const reached = (from) => seen.slice(from).map((one) => one.text.split(R)[0]).join(" + ") || "-";
const show = (name, status, from, rest = "") => console.log(`${name.padEnd(44)} ${status.padEnd(34)} server: ${reached(from).slice(0, 110)} ${rest}`);
const one = async (name, bytes, options) => {
  const from = seen.length;
  const text = await raw(bytes, options);
  show(name, first(text), from);
  return { text, got: seen.slice(from) };
};
const over2 = (headers, body) => new Promise((resolve) => {
  const session = h2(`https://${HOST}`, { createConnection: () => secure({ ALPNProtocols: ["h2"] }) });
  let status = "";
  const done = (word) => { session.destroy(); resolve(word); };
  session.on("error", (error) => done(`error ${error.code}`));
  const stream = session.request(headers, { endStream: body === undefined });
  stream.on("response", (got) => { status = String(got[":status"]); });
  stream.on("data", () => undefined);
  stream.on("error", (error) => done(`error ${error.code}`));
  stream.on("end", () => done(status));
  if (body !== undefined) stream.end(body);
});

async function targets() {
  console.log("== targets");
  await one("OPTIONS *", get("*", [], "OPTIONS"));
  await one("CONNECT /v1/catalog", get("/v1/catalog", [], "CONNECT"));
  await one("CONNECT 127.0.0.1:3000", get("127.0.0.1:3000", [], "CONNECT"));
  for (const target of ["/v1/a?x#y", "/v1/a#x", "/v1/a;x", "/v1/a?b;c=d&%zz&e=%", "/v1/a?q=\xc3\xa9", "/v1/a?../../readyz", "/v1/a??x", "/v1/a/",
    "/v1/", "/v1?x", "/v1/a//", "/v1/-/~", "/v1/a...b", "/v1/a/..", "/v1/a%2f", "/v1/.well-known", "/healthz?", "/healthz?x=/readyz", "/healthz;x",
    "/healthz#x", "\\v1\\a", "v1/a", "http:/v1/a", `http://${HOST}/v1/a`, `https://x@${HOST}/v1/a`, `https://${HOST}`, "https://other.test/v1/a",
    `//${HOST}/v1/a`, "/v1/a\tb"]) await one(JSON.stringify(target).slice(0, 44), get(target));
  await one("other Host, our absolute address", get(`https://${HOST}/v1/a`, [], "GET", "Host: other.test"));
  await one("our Host, other absolute address", get("https://other.test/v1/a"));
  await one("two Host lines", get("/v1/a", ["Host: other.test"]));
  await one("no Host", get("/v1/a", [], "GET", ""));
  await one("HTTP/1.0 with Host", `GET /v1/a HTTP/1.0${R}Host: ${HOST}${R}${R}`);
  await one("Host in capitals", get("/v1/a", [], "GET", "Host: DOOR.TEST"));
  await one("Host with a last dot", get("/v1/a", [], "GET", "Host: door.test."));
  await one("Host with another port", get("/v1/a", [], "GET", "Host: door.test:1"));
  await one("query of 11 000", get(`/v1/a?q=${"a".repeat(11_000)}`));
  await one("query of 20 000", get(`/v1/a?q=${"a".repeat(20_000)}`));
  for (const method of ["FOO", "get", "TRACE", "HEAD", "PRI", "PATCH"]) await one(`${method} /v1/a`, get("/v1/a", [], method));
  await one("HEAD /healthz", get("/healthz", [], "HEAD"));
  await one("POST /healthz, override GET", get("/healthz", ["X-HTTP-Method-Override: GET", "Content-Length: 0"], "POST"));
  await one("Upgrade: h2c", get("/v1/a", []).replace("Connection: close", "Connection: Upgrade, HTTP2-Settings\r\nUpgrade: h2c\r\nHTTP2-Settings: AAMAAABkAAQAAP__"));
  await one("Upgrade: websocket on /healthz", get("/healthz").replace("Connection: close", "Connection: Upgrade\r\nUpgrade: websocket"), { ms: 1_500 });
  const two = await one("length and chunks together", get("/v1/a", ["Content-Length: 5", "Transfer-Encoding: chunked"], "POST") + `0${R}${R}GET /readyz HTTP/1.1${R}Host: ${HOST}${R}${R}`);
  console.log("   ", JSON.stringify(two.got.map((item) => item.text)));
  await one("two lengths", get("/v1/a", ["Content-Length: 5", "Content-Length: 6"], "POST") + "aaaaaa");
  await one("space before the colon", get("/v1/a", ["Transfer-Encoding : chunked"], "POST"));
}

async function second() {
  console.log("== HTTP/2");
  const base = { ":scheme": "https", ":authority": HOST, ":method": "GET" };
  for (const [name, headers] of [["/v1/a", { ":path": "/v1/a" }], ["path *", { ":path": "*", ":method": "OPTIONS" }],
    ["other authority", { ":path": "/v1/a", ":authority": "other.test" }], ["other host header", { ":path": "/v1/a", host: "other.test" }],
    ["absolute path", { ":path": `https://${HOST}/readyz` }], ["//readyz", { ":path": "//readyz" }], ["/v1/a?x#y", { ":path": "/v1/a?x#y" }],
    ["/v1/../readyz", { ":path": "/v1/../readyz" }], ["scheme http", { ":path": "/v1/a", ":scheme": "http" }]]) {
    const from = seen.length;
    show(name, await over2({ ...base, ...headers }), from);
  }
  const from = seen.length;
  const status = await over2({ ...base, ":path": "/v1/h2head", ":method": "POST", "x-forwarded-for": "192.0.2.7", forwarded: "for=192.0.2.8",
    authorization: "Bearer a", "client-version": ["1", "2"], cookie: "a=1" }, "body");
  console.log("POST with headers", status, JSON.stringify(seen[from]?.text));
  const none = seen.length;
  console.log("DELETE without body", await over2({ ...base, ":path": "/v1/account", ":method": "DELETE" }), JSON.stringify(seen[none]?.text));
}

async function headers() {
  console.log("== what the server gets");
  for (const [name, bytes] of [["GET without User-Agent", get("/v1/a", ["X_Forwarded_For: 1", "X-own: Mixed Case ", "Cookie: a=1", "Cookie: b=2"])],
    ["DELETE, length 0", get("/v1/account", ["Content-Length: 0"], "DELETE")], ["POST, length 0", get("/v1/a", ["Content-Length: 0"], "POST")],
    ["POST without length", get("/v1/a", [], "POST")], ["Expect", `${get("/v1/a", ["Content-Length: 1", "Expect: 100-continue"], "POST")}x`],
    ["GET with a body", `${get("/v1/a", ["Content-Length: 1"])}x`], ["TE and trailers", `${get("/v1/a", ["Transfer-Encoding: chunked", "TE: trailers", "Trailer: X-T"], "POST")}1${R}x${R}0${R}X-T: v${R}${R}`],
    ["named in Connection", get("/v1/a", ["Authorization: Bearer a"]).replace("Connection: close", "Connection: close, Authorization")]]) {
    const { got } = await one(name, bytes);
    console.log("   ", JSON.stringify(got.map((item) => item.text)));
  }
}

async function replies() {
  console.log("== what the caller gets");
  const say = (text) => (socket) => socket.end(text);
  answers.set("/v1/r1", say(`HTTP/1.1 200 OK${R}Set-Cookie: a=1${R}Set-Cookie: b=2${R}Server: x${R}Via: y${R}X-Own: z${R}Content-Length: 2${R}${R}ok`));
  answers.set("/v1/r2", say(`HTTP/1.1 103 Early Hints${R}Link: </x>${R}${R}HTTP/1.1 200 OK${R}Transfer-Encoding: chunked${R}Trailer: X-T${R}${R}2${R}ok${R}0${R}X-T: v${R}${R}`));
  answers.set("/v1/r3", say(`HTTP/1.1 204 No Content${R}${R}`));
  answers.set("/v1/r4", say("garbage that is no answer\r\n\r\n"));
  answers.set("/v1/r5", say(`HTTP/1.1 200 OK${R}Content-Length: 100${R}${R}cut`));
  answers.set("/v1/r6", say(`HTTP/1.1 101 Switching Protocols${R}Upgrade: other${R}Connection: Upgrade${R}${R}`));
  answers.set("/v1/r7", say(`HTTP/1.1 404 Not Found${R}Content-Length: 21${R}Content-Type: application/json${R}${R}{"error":"not_found"}`));
  for (const name of ["r1", "r2", "r3", "r4", "r5", "r7"]) console.log(name, JSON.stringify(await raw(get(`/v1/${name}?mkquery`, ["X-Own: mkheader"]))));
  console.log("r6", JSON.stringify(await raw(get("/v1/r6?mkquery").replace("Connection: close", "Connection: Upgrade\r\nUpgrade: websocket"))));
}

// Longer than the door's 30 s for a request: does an answer that takes its time still come, and once?
async function slow() {
  for (const path of ["/v1/s1", "/v1/s2", "/v1/s3"]) answers.set(path, (socket) => setTimeout(() => socket.end(`HTTP/1.1 200 OK${R}Content-Length: 2${R}${R}ok`), 33_000));
  const start = Date.now();
  const took = async (name, run) => { const word = await run; return `${name}: ${word} after ${((Date.now() - start) / 1000).toFixed(1)} s`; };
  return Promise.all([took("answer after 33 s, GET", raw(get("/v1/s1"), { ms: 45_000 }).then(first)),
    took("answer after 33 s, POST", raw(`${get("/v1/s2", ["Content-Length: 1"], "POST")}x`, { ms: 45_000 }).then(first)),
    took("answer after 33 s, HTTP/2", over2({ ":path": "/v1/s3", ":authority": HOST, ":scheme": "https", ":method": "GET" }))]);
}

// An open channel when the door is stopped.
async function channel() {
  answers.set("/v1/events", (socket) => { socket.write(`HTTP/1.1 101 Switching Protocols${R}Upgrade: websocket${R}Connection: Upgrade${R}${R}hello`); });
  return raw(get("/v1/events", ["Sec-WebSocket-Protocol: yaarian.v1, mkkey", "Sec-WebSocket-Key: AAAAAAAAAAAAAAAAAAAAAA==", "Sec-WebSocket-Version: 13"])
    .replace("Connection: close", "Connection: Upgrade\r\nUpgrade: websocket"), { ms: 60_000 });
}

try {
  await start();
  const waits = slow();
  await targets();
  await second();
  await headers();
  await replies();
  await raw("GET /mkpath\r\n\r\n");
  await raw(`GET /v1/mkpath HTTP/1.1\r\nHost: ${HOST}\r\nmk bad header\r\n\r\n`);
  await raw("\x16\x03\x01\x00\x05mkpath", { plain: httpPort });
  console.log("==", (await waits).join("; "));
  const open = channel();
  await sleep(500);
  const begin = Date.now();
  compose(["stop"]);
  console.log(`stopped with an open channel in ${((Date.now() - begin) / 1000).toFixed(1)} s; the caller had`, JSON.stringify((await open).slice(-30)));
  const rows = log().split("\n");
  const bad = rows.filter((row) => row.includes(CALLER) || /mk(path|query|header|key)|"uri"|"headers"/.test(row));
  console.log(`log: ${rows.length} rows, with something of a caller: ${bad.length}`);
  for (const row of bad) console.log(row);
  for (const row of rows.slice(-12)) console.log("  last:", row.slice(0, 220));
} finally {
  end();
}
