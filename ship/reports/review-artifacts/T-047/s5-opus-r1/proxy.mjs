// node proxy.mjs LISTEN_PORT TARGET_PORT DELAY_MS SECONDS   every new connection is passed on DELAY_MS late; ends by itself
import net from "node:net";

const [listen, target, delay, seconds] = process.argv.slice(2).map(Number);
const server = net.createServer((client) => {
  client.pause();
  client.on("error", () => undefined);
  setTimeout(() => {
    const upstream = net.connect(target, "127.0.0.1");
    upstream.on("error", () => client.destroy());
    client.pipe(upstream);
    upstream.pipe(client);
    client.on("close", () => upstream.destroy());
    client.resume();
  }, delay);
});
server.listen(listen, "127.0.0.1");
setTimeout(() => process.exit(0), seconds * 1000);
