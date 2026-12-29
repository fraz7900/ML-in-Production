// Which pipelined answers get `close` when the connection goes: one not ended, and one ended while it waits.
import { createServer } from "node:http";
import { connect } from "node:net";

for (const [ended, cutBy] of [[false, "client"], [true, "client"], [false, "server"], [true, "server"]]) {
  const seen = [];
  let socket;
  const server = createServer((request, response) => {
    socket = request.socket;
    response.once("close", () => seen.push(`close ${request.url}`));
    if (request.url !== "/first" && ended) response.end("x");
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const client = connect(server.address().port, "127.0.0.1");
  client.write(["first", "second", "third"].map((path) => `GET /${path} HTTP/1.1\r\nHost: x\r\n\r\n`).join(""));
  await new Promise((done) => setTimeout(done, 200));
  (cutBy === "client" ? client : socket).destroy();
  await new Promise((done) => setTimeout(done, 200));
  process.stdout.write(`ended while queued: ${ended}, cut by ${cutBy}: ${JSON.stringify(seen)}\n`);
  client.destroy();
  server.closeAllConnections();
  server.close();
}
