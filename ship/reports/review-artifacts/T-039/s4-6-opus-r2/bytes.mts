// Review probe (T-039 S4.6, Opus R2): bytes, ends, closing, odd values. Loopback only. Ends by itself if nothing is left open.
import { createHash, randomBytes, randomInt } from "node:crypto";
import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { startDelay } from "../../projects/yaarian/scripts/phone-test-delay.ts";

const HOST = "127.0.0.1";
const listen = async (s: Server) => { await once(s.listen(0, HOST), "listening"); return (s.address() as AddressInfo).port; };
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const handles = () => process.getActiveResourcesInfo().filter((n) => /TCP|Timeout/.test(n)).length;
const quiet = (s: Socket) => s.on("error", () => {});

console.log("--- 1. three ports of one instance, both ways, random pieces, slow readers, changing settings, holds");
{
  let bad = 0;
  await Promise.all(Array.from({ length: 10 }, async (_, i) => {
    const servers: Server[] = [];
    const accepted: Array<Promise<Socket>> = [];
    const ports = [];
    for (let p = 0; p < 3; p++) {
      let take!: (s: Socket) => void;
      accepted.push(new Promise((r) => (take = r)));
      const server = createServer({ allowHalfOpen: true }, take);
      servers.push(server);
      ports.push({ listenPort: 0, targetPort: await listen(server) });
    }
    const slow = await startDelay({ ports, delayMsPerDirection: randomInt(40), maxBufferedBytes: [1, 500, 65_536, 1_048_576][i % 4]!, bytesPerSecondPerDirection: i % 2 ? 900_000 : null });
    let on = true;
    const changes = (async () => {
      while (on) {
        await sleep(40);
        slow.set({ delayMsPerDirection: randomInt(60), bytesPerSecondPerDirection: randomInt(3) ? null : 900_000 });
        if (randomInt(4) === 0) try { slow.hold(0.08); } catch { /* one is running */ }
      }
    })();
    await Promise.all(slow.ports.map(async (port, p) => {
      const near = connect({ host: HOST, port, allowHalfOpen: true });
      const far = await accepted[p]!;
      const up = randomBytes(randomInt(1, 400_000)), down = randomBytes(randomInt(1, 400_000));
      const send = async (s: Socket, data: Buffer) => {
        for (let at = 0; at < data.length; ) {
          const n = randomInt(1, 40_000);
          if (!s.write(data.subarray(at, at + n))) await once(s, "drain");
          if (randomInt(6) === 0) await sleep(randomInt(8));
          at += n;
        }
        s.end();
      };
      const read = async (s: Socket) => {
        const parts: Buffer[] = [];
        s.on("data", (d: Buffer) => { parts.push(d); if (randomInt(15) === 0) { s.pause(); setTimeout(() => s.resume(), randomInt(15)); } });
        await once(s, "end");
        return Buffer.concat(parts);
      };
      const [a, b] = await Promise.all([read(far), read(near), send(near, up), send(far, down)]);
      if (sha(a) !== sha(up) || sha(b) !== sha(down)) { bad++; console.log(`run ${i} port ${p}: DIFFERENT`); }
    }));
    on = false;
    await changes;
    await slow.close();
    for (const s of servers) s.close();
  }));
  console.log(`30 two-way transfers, ${bad} different`);
}

console.log("--- 2. close() in the middle of 40 busy connections on two ports, 10 times, every third during a hold");
{
  const server = createServer((s) => void quiet(s).pipe(s));
  const targetPort = await listen(server);
  await sleep(100);
  const before = handles();
  let slowest = 0;
  for (let round = 0; round < 10; round++) {
    const slow = await startDelay({ ports: [{ listenPort: 0, targetPort }, { listenPort: 0, targetPort }], delayMsPerDirection: randomInt(80), bytesPerSecondPerDirection: round % 2 ? 100_000 : null });
    const clients = Array.from({ length: 40 }, (_, i) => { const c = quiet(connect({ host: HOST, port: slow.ports[i % 2]! })).resume(); c.write(Buffer.alloc(200_000)); return c; });
    await sleep(randomInt(60));
    if (round % 3 === 0) slow.hold(60);
    const t = performance.now();
    await slow.close();
    slowest = Math.max(slowest, performance.now() - t);
    await sleep(60);
    for (const c of clients) c.destroy();
  }
  await sleep(200);
  console.log(`slowest close ${slowest.toFixed(0)} ms; handles before ${before}, after ${handles()}`);
  server.close();
}

console.log("--- 3. target sends 200,000 bytes and closes; the phone keeps its side open; rate, delay and a hold");
{
  const data = randomBytes(200_000);
  const server = createServer((s) => void quiet(s).end(data));
  const slow = await startDelay({ ports: [{ listenPort: 0, targetPort: await listen(server) }], delayMsPerDirection: 50, bytesPerSecondPerDirection: 200_000 });
  const near = quiet(connect({ host: HOST, port: slow.ports[0]! }));
  const parts: Buffer[] = [];
  near.on("data", (d: Buffer) => parts.push(d));
  setTimeout(() => slow.hold(0.3), 300);
  await once(near, "close");
  console.log(`same: ${sha(Buffer.concat(parts)) === sha(data)}`);
  await slow.close();
  server.close();
}

console.log("--- 4. memory: nobody reads, 64 KiB limit, 31 MB offered");
{
  let far!: Socket;
  const server = createServer((s) => { far = quiet(s).pause(); });
  const slow = await startDelay({ ports: [{ listenPort: 0, targetPort: await listen(server) }], maxBufferedBytes: 65_536, delayMsPerDirection: 60_000 });
  const c = quiet(connect({ host: HOST, port: slow.ports[0]! }));
  await once(c, "connect");
  for (let i = 0; i < 480; i++) c.write(Buffer.alloc(65_536));
  await sleep(400);
  console.log(`left the sender: ${c.bytesWritten - c.writableLength} bytes, kernel buffers included`);
  c.destroy();
  far?.destroy();
  await slow.close();
  server.close();
}

console.log("--- 5. odd values (only loopback addresses are tried)");
const ports = (listenPort: unknown, targetPort: unknown = 9) => ({ ports: [{ listenPort, targetPort }] });
for (const [name, options] of [
  ["listenPort {port:0,host:127.0.0.2}", ports({ port: 0, host: "127.0.0.2" })],
  ["listenPort null", ports(null)], ["listenPort NaN", ports(Number.NaN)], ["listenPort 65536", ports(65_536)], ["listenPort [0]", ports([0])], ["listenPort 0n", ports(0n)],
  ["targetPort {port:9,host:127.0.0.2}", ports(0, { port: 9, host: "127.0.0.2" })], ["targetPort [9]", ports(0, [9])],
  ["listenHost ''", { ...ports(0), listenHost: "" }], ["listenHost null", { ...ports(0), listenHost: null }], ["listenHost ::1", { ...ports(0), listenHost: "::1" }],
  ["listenHost ::ffff:127.0.0.1", { ...ports(0), listenHost: "::ffff:127.0.0.1" }], ["listenHost with a space", { ...ports(0), listenHost: "127.0.0.1 " }], ["targetHost ['127.0.0.1']", { ...ports(0), targetHost: ["127.0.0.1"] }],
  ["host inside the pair", { ports: [{ listenPort: 0, targetPort: 9, host: "127.0.0.2", listenHost: "127.0.0.2" }] }],
  ["delay '150'", { ...ports(0), delayMsPerDirection: "150" }], ["delay null", { ...ports(0), delayMsPerDirection: null }], ["ports [null]", { ports: [null] }],
] as Array<[string, object]>) {
  try {
    const slow = await startDelay(options as Parameters<typeof startDelay>[0]);
    let reached = "";
    for (const host of ["127.0.0.1", "127.0.0.2"]) {
      const s = connect({ host, port: slow.ports[0]! });
      reached += await new Promise<string>((r) => s.once("connect", () => r(` ${host}`)).once("error", () => r("")));
      s.destroy();
    }
    console.log(`${name}: ACCEPTED, reachable at${reached}`);
    await slow.close();
  } catch (error) { console.log(`${name}: refused (${(error as Error).message.slice(0, 70)})`); }
}
await sleep(100);
console.log(`handles at the end: ${handles()}`);
