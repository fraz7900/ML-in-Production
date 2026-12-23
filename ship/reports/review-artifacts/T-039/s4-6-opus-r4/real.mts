// Real sockets on 127.0.0.1. Usage: real.mts rate | bytes
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { loadavg } from "node:os";
import { buffer } from "node:stream/consumers";
import { setTimeout as sleep } from "node:timers/promises";
import * as head from "./real-head.mts";
import * as old from "./real-old.mts";

const host = "127.0.0.1";
async function pair(program: typeof head, options: object) {
  const server = createServer({ allowHalfOpen: true });
  await once(server.listen(0, host), "listening");
  const link = await program.startDelay({ ports: [{ listenPort: 0, targetPort: (server.address() as AddressInfo).port }], handshakeDelay: false, ...options });
  const accepted = once(server, "connection");
  const near = connect({ host, port: link.ports[0]!, allowHalfOpen: true });
  const [far] = (await accepted) as [Socket];
  for (const s of [near, far]) s.setNoDelay(true).on("error", () => {});
  return { near, far, link, async close() { near.destroy(); far.destroy(); await link.close(); server.close(); } };
}
const lastOf = (socket: Socket, count: number) => new Promise<number>((done) => {
  let seen = 0;
  socket.on("data", (d: Buffer) => { seen += d.length; if (seen >= count) done(performance.now()); });
});
const load = () => `load ${loadavg()[0]!.toFixed(1)}`;

if (process.argv[2] === "rate") {
  // The rate falls, then the link is dead for one second. n / rate from the end of the hold is the least possible.
  for (const [from, to, bytes] of [[16_000, 1_000, 800], [1_000_000, 16_000, 50_000]] as const) {
    for (const [name, program] of [["head", head], ["45ba7e6d", old]] as const) {
      const times: string[] = [];
      for (let i = 0; i < 2; i++) {
        const p = await pair(program as never, { bytesPerSecondPerDirection: from });
        const last = lastOf(p.far, bytes);
        p.near.write(Buffer.alloc(bytes));
        await sleep(5);
        p.link.hold(1);
        const end = performance.now() + 1000;
        p.link.set({ bytesPerSecondPerDirection: to });
        times.push(((await last) - end).toFixed(0));
        await p.close();
      }
      console.log(`${from} -> ${to} bytes/s, ${bytes} bytes, ms after the hold: ${times.join(", ")} (least possible ${(bytes / to) * 1000}) ${name}, ${load()}`);
    }
  }
}
if (process.argv[2] === "bytes") {
  const jobs = Array.from({ length: 12 }, async (_, n) => {
    const p = await pair(head, { delayMsPerDirection: n % 3 * 8, bytesPerSecondPerDirection: 2_000_000, maxBufferedBytes: 128 * 1024 });
    const [a, b] = [randomBytes(1_500_000), randomBytes(1_500_000)];
    const got = Promise.all([buffer(p.far), buffer(p.near)]);
    const send = async (s: Socket, d: Buffer) => {
      for (let i = 0; i < d.length;) { const k = 1 + Math.floor(Math.random() * 60_000); s.write(d.subarray(i, i + k)); i += k; if (Math.random() < 0.3) await sleep(3); }
      s.end();
    };
    void send(p.near, a); void send(p.far, b);
    let holds = 0;
    let busy = true;
    void got.then(() => (busy = false));
    while (busy) {
      await sleep(20 + Math.random() * 60);
      try { p.link.hold(0.002 + Math.random() * 0.05); holds++; } catch { /* one is running */ }
      if (Math.random() < 0.4) p.link.set({ bytesPerSecondPerDirection: [null, 1_000_000, 4_000_000][Math.floor(Math.random() * 3)]! });
    }
    const [x, y] = await got;
    assert.ok(x.equals(a) && y.equals(b));
    await p.close();
    return holds;
  });
  console.log("24 streams of 1.5 MB equal; holds in each:", (await Promise.all(jobs)).join(","), load());
}
