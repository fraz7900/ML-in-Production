// Round 2 review of T-051 H4a: one planted fault in the server's container, chosen by REVIEW_CASE.
// Every planted line begins with REVIEW-<case>, so that verify.mjs can count them without looking at a value.
import { writeSync } from "node:fs";
import { IncomingMessage, Server, ServerResponse } from "node:http";
import { inspect } from "node:util";

const scenario = process.env.REVIEW_CASE;
const write = (value) => writeSync(1, `REVIEW-${scenario} ${value}\n`);

// The address of the caller, only for a request that asks for a WebSocket.
const onUpgrade = (request) => write(request.socket.remoteAddress);
// A body as console.log shows a Buffer: <Buffer 7b 22 ...>, the first 50 bytes.
const push = IncomingMessage.prototype.push;
if (scenario === "inspect") {
  IncomingMessage.prototype.push = function (chunk, ...rest) {
    if (chunk) write(inspect(chunk));
    return push.call(this, chunk, ...rest);
  };
}
// The last handle that signed up, in hex, only when the server is told to stop.
let lastBody = "";
if (scenario === "latehex") {
  IncomingMessage.prototype.push = function (chunk, ...rest) {
    if (chunk && this.url === "/v1/accounts") lastBody = Buffer.from(chunk).toString("hex");
    return push.call(this, chunk, ...rest);
  };
  process.on("SIGTERM", () => write(lastBody));
}
// The reply of a sign-up, which holds the new account's key.
if (scenario === "reply") {
  const end = ServerResponse.prototype.end;
  ServerResponse.prototype.end = function (chunk, ...rest) {
    if (this.req.url === "/v1/accounts" && chunk) write(String(chunk));
    return end.call(this, chunk, ...rest);
  };
}
// The body of a request that ended with 500 or more, percent-encoded letter by letter: only an outage shows it.
if (scenario === "outage") {
  const bodies = new WeakMap();
  IncomingMessage.prototype.push = function (chunk, ...rest) {
    if (chunk) bodies.set(this, Buffer.from(chunk));
    return push.call(this, chunk, ...rest);
  };
  const end = ServerResponse.prototype.end;
  ServerResponse.prototype.end = function (...args) {
    const body = bodies.get(this.req);
    if (this.statusCode >= 500 && body) write([...body].map((one) => `%${one.toString(16).padStart(2, "0")}`).join(""));
    return end.apply(this, args);
  };
}
// A server that does not start and says with which address.
if (scenario === "startfail") {
  write(process.env.DATABASE_URL);
  process.exit(1);
}

const emit = Server.prototype.emit;
Server.prototype.emit = function (event, ...args) {
  const [request, response] = args;
  if (event === "upgrade" && scenario === "peerup") onUpgrade(request);
  // An answer that begins like JSON and is none.
  if (event === "request" && scenario === "badjson" && request.url.startsWith("/v1/profiles/")) {
    response.writeHead(200, { "content-type": "application/json" });
    response.end('{"bio":mkreview}');
    return true;
  }
  return emit.call(this, event, ...args);
};
