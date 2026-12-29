// Does a Node server hear that a phone left while its upgrade is not yet answered? The response is assigned to the
// socket the way @fastify/websocket does it (index.js, onUpgrade).
import { createServer, ServerResponse } from "node:http";
import { connect } from "node:net";

for (const leave of ["destroy", "end", "resetAndDestroy"]) {
  const server = createServer();
  const heard = [];
  server.on("upgrade", (request, socket) => {
    socket.on("error", (error) => heard.push(`socket error ${error.code}`));
    const response = new ServerResponse(request);
    response.assignSocket(socket);
    response.on("close", () => heard.push("response close"));
    socket.on("close", () => heard.push("socket close"));
    setTimeout(() => phone[leave](), 20);
    setTimeout(() => {
      console.log(leave, JSON.stringify({ heard, destroyed: socket.destroyed, flowing: socket.readableFlowing,
        readableEnded: socket.readableEnded, responseDestroyed: response.destroyed }));
      socket.destroy();
      server.close();
    }, 1_000);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const phone = connect(server.address().port, "127.0.0.1");
  phone.on("error", () => undefined);
  phone.write("GET / HTTP/1.1\r\nhost: x\r\nconnection: upgrade\r\nupgrade: websocket\r\n\r\n");
  await new Promise((resolve) => server.on("close", resolve));
}
