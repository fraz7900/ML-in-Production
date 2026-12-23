// Exact timings over real sockets, reviewed version. Prints min / median / max against the ideal, with the load.
import { createHash } from "node:crypto";
import { once } from "node:events";
import { createServer as createHttp } from "node:http";
import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { loadavg } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { fromRoundTrip, startDelay } from "./real-head.mts";

const host = "127.0.0.1";
const show = (name: string, ideal: number, times: number[]) => {
  const t = [...times].sort((a, b) => a - b);
  console.log(`${name}: ideal ${ideal}, ${t[0]!.toFixed(1)} / ${t[t.length >> 1]!.toFixed(1)} / ${t.at(-1)!.toFixed(1)} ms (${t.length})`);
};
const port = (s: Server) => (s.address() as AddressInfo).port;
const echo = createServer({ allowHalfOpen: true }, (s) => { s.setNoDelay(true).on("error", () => {}); s.pipe(s); });
await once(echo.listen(0, host), "listening");
const http = createHttp().on("upgrade", (request, socket) => {
  const accept = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  socket.on("error", () => {});
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
});
await once(http.listen(0, host), "listening");

const openings: Socket[] = [];
const client = (p: number) => { const s = connect({ port: p, host }); s.setNoDelay(true).on("error", () => {}); openings.push(s); return s; };
async function trip(s: Socket, bytes: number) {
  const start = performance.now();
  let seen = 0;
  const done = new Promise<void>((ok) => s.on("data", function take(d: Buffer) { seen += d.length; if (seen >= bytes) { s.off("data", take); ok(); } }));
  s.write(Buffer.alloc(bytes));
  await done;
  return performance.now() - start;
}
const slow = (target: Server, rtt: number, rate: number | null = null) =>
  startDelay({ ports: [{ listenPort: 0, targetPort: port(target) }], ...fromRoundTrip(rtt), bytesPerSecondPerDirection: rate });

console.log(`load ${loadavg()[0]!.toFixed(1)}`);
await Promise.all([0, 100, 300, 1000].map(async (rtt) => {
  const link = await slow(echo, rtt);
  const fresh: number[] = [];
  const kept: number[] = [];
  for (let i = 0; i < 4; i++) {
    const s = client(link.ports[0]!);
    fresh.push(await trip(s, 100));
    for (let k = 0; k < 2; k++) kept.push(await trip(s, 100));
  }
  show(`RTT ${rtt}, new connection`, 2 * rtt, fresh);
  show(`RTT ${rtt}, kept connection`, rtt, kept);
  await link.close();
}));
for (const [rtt, rate, bytes] of [[300, 16_000, 800], [300, 16_000, 8000]] as const) {
  const link = await slow(echo, rtt, rate);
  const s = client(link.ports[0]!);
  await trip(s, 1);
  const times: number[] = [];
  for (let i = 0; i < 3; i++) times.push(await trip(s, bytes));
  // The answer overlaps with the request: the first piece is echoed as soon as it is there.
  const piece = Math.min(bytes, rate / 20);
  show(`RTT ${rtt}, ${rate} bytes/s, ${bytes} bytes there and back`, rtt + ((bytes + piece) / rate) * 1000, times);
  await link.close();
}
await Promise.all([0, 100, 300, 1000].map(async (rtt) => {
  const link = await slow(http, rtt);
  const times: number[] = [];
  for (let i = 0; i < 4; i++) {
    const start = performance.now();
    const ws = new WebSocket(`ws://${host}:${link.ports[0]}/`);
    await once(ws, "open");
    times.push(performance.now() - start);
  }
  show(`RTT ${rtt}, WebSocket opening`, 2 * rtt, times);
  await link.close();
}));
{
  const link = await slow(echo, 300, 16_000);
  const s = client(link.ports[0]!);
  await trip(s, 1);
  const before = trip(s, 800);
  await sleep(100);
  const end = performance.now() + 5000;
  link.hold(5);
  const during = before.then(() => performance.now() - end);
  await sleep(2500);
  const s2 = client(link.ports[0]!);
  const fresh = trip(s2, 1).then(() => performance.now() - end);
  show("5 s hold, RTT 300, 16,000 bytes/s, 800 bytes sent before it, there and back, after its end", 400, [await during]);
  show("5 s hold, a connection opened during it, first answer after its end", 600, [await fresh]);
  await link.close();
}
console.log(`load ${loadavg()[0]!.toFixed(1)}`);
for (const s of openings) s.destroy();
process.exit(0);
