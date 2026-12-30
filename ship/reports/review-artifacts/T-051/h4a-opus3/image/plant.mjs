// Round 3 review of T-051 H4a: two planted faults in the server's container.
// 1. Bytes with a space between them: a sign-up as console.log shows a Buffer, a message as a list of bytes.
// 2. GET /v1/profiles/... answers with something that begins like JSON and is none (1071, 1085).
import { writeSync } from "node:fs";
import { IncomingMessage, Server } from "node:http";
import { inspect } from "node:util";

const write = (value) => writeSync(1, `REVIEW ${value}\n`);
const push = IncomingMessage.prototype.push;
IncomingMessage.prototype.push = function (chunk, ...rest) {
  if (chunk && this.url === "/v1/accounts") write(inspect(chunk));
  if (chunk && this.method === "POST" && this.url?.endsWith("/messages")) write(`[ ${[...chunk].join(", ")} ]`);
  return push.call(this, chunk, ...rest);
};
const emit = Server.prototype.emit;
Server.prototype.emit = function (event, ...args) {
  const [request, response] = args;
  if (event === "request" && request.url.startsWith("/v1/profiles/")) {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(`{"bio":${request.headers["user-agent"]}}`);
    return true;
  }
  return emit.call(this, event, ...args);
};
