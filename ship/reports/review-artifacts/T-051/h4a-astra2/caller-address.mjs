// Review of T-051 H4a: a caller can have a loopback address of its own, so the address the server sees can be searched for.
// Run: node data/h4a-review/caller-address.mjs
import { createServer, request } from "node:http";

const server = createServer((incoming, reply) => reply.end(incoming.socket.remoteAddress));
server.listen(0, "127.0.0.1", () => {
  const { port } = server.address();
  request({ host: "127.0.0.1", port, localAddress: "127.77.113.42" }, (reply) => {
    reply.on("data", (seen) => console.log(`the server sees ${seen}`));
    reply.on("end", () => server.close());
  }).end();
});
