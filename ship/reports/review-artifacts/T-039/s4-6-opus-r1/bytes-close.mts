// Review probe (T-039 S4.6, Opus R1): bytes, ends, closing, odd values. Loopback only.
import { createHash, randomBytes, randomInt } from "node:crypto";
import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { startDelay } from "../../projects/yaarian/scripts/phone-test-delay.ts";

const HOST = "127.0.0.1";
const listen = async (s: Server) => {
  await once(s.listen(0, HOST), "listening");
  return (s.address() as AddressInfo).port;
};
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex").slice(0, 12);
const handles = () => process.getActiveResourcesInfo().filter((n) => /TCP|Timeout/.test(n)).length;

console.log("--- 1. random transfers both ways at once, slow readers, settings changed on the way");
{
  let bad = 0;
  const runs = 24;
  await Promise.all(Array.from({ length: runs }, async (_, i) => {
    const up = randomBytes(randomInt(1, 900_000)), down = randomBytes(randomInt(1, 900_000));
    const send = async (s: Socket, data: Buffer) => {
      for (let at = 0; at < data.length;) {
        const n = randomInt(1, 40_000);
        if (!s.write(data.subarray(at, at + n))) await once(s, "drain");
        if (randomInt(6) === 0) await sleep(randomInt(8));
        at += n;
      }
      s.end();
    };
    const read = async (s: Socket) => {
      const parts: Buffer[] = [];
      s.on("data", (d: Buffer) => {
        parts.push(d);
        if (randomInt(15) === 0) { s.pause(); setTimeout(() => s.resume(), randomInt(15)); }
      });
      await once(s, "end");
      return Buffer.concat(parts);
    };
    let accept!: (s: Socket) => void;
    const got = new Promise<Socket>((r) => (accept = r));
    const server = createServer({ allowHalfOpen: true }, accept);
    const slow = await startDelay({
      listenPort: 0, targetPort: await listen(server), delayMsPerDirection: randomInt(40),
      bytesPerSecondPerDirection: i % 3 === 0 ? 800_000 : null, maxBufferedBytes: [1, 500, 64 * 1024, 1024 * 1024][i % 4]!,
    });
    const near = connect({ host: HOST, port: slow.port, allowHalfOpen: true });
    const far = await got;
    let on = true;
    void (async () => { while (on) { await sleep(20); if (on) slow.set({ delayMsPerDirection: randomInt(60), bytesPerSecondPerDirection: randomInt(3) ? null : 700_000 }); } })();
    const [a, b] = await Promise.all([read(far), read(near), send(near, up), send(far, down)]);
    on = false;
    if (sha(a) !== sha(up) || sha(b) !== sha(down)) { bad++; console.log(`run ${i}: BYTES DIFFER up ${a.length}/${up.length} down ${b.length}/${down.length}`); }
    await slow.close();
    server.close();
  }));
  console.log(`${runs} runs, ${bad} with different bytes`);
}

console.log("--- 2. the target sends 200,000 bytes and closes normally while the phone reads slowly and has not ended its side");
{
  const data = randomBytes(200_000);
  const server = createServer((s) => { s.on("error", () => {}); s.end(data); });
  const slow = await startDelay({ listenPort: 0, targetPort: await listen(server), delayMsPerDirection: 50, bytesPerSecondPerDirection: 200_000 });
  const near = connect({ host: HOST, port: slow.port });
  const parts: Buffer[] = [];
  let error = "";
  near.on("data", (d: Buffer) => parts.push(d)).on("error", (e: NodeJS.ErrnoException) => (error = e.code ?? "?"));
  await once(near, "close");
  console.log(`got ${Buffer.concat(parts).length} of 200000, same: ${sha(Buffer.concat(parts)) === sha(data)}, error: ${error || "none"}`);
  await slow.close();
  server.close();
}

console.log("--- 3. close() in the middle of 40 busy connections, 10 times");
{
  const server = createServer((s) => { s.on("error", () => {}); s.pipe(s); });
  const port = await listen(server);
  await sleep(50);
  const before = handles();
  for (let round = 0; round < 10; round++) {
    const slow = await startDelay({ listenPort: 0, targetPort: port, delayMsPerDirection: randomInt(80), bytesPerSecondPerDirection: round % 2 ? 100_000 : null });
    const clients = Array.from({ length: 40 }, () => {
      const c = connect({ host: HOST, port: slow.port }).on("error", () => {});
      c.resume();
      c.write(Buffer.alloc(200_000));
      return c;
    });
    await sleep(randomInt(60));
    const t = performance.now();
    await slow.close();
    if (performance.now() - t > 500) console.log(`close took ${(performance.now() - t).toFixed(0)} ms`);
    await sleep(60);
    for (const c of clients) c.destroy();
  }
  await sleep(150);
  console.log(`handles before ${before}, after ${handles()}`);
  server.close();
}

console.log("--- 4. how much is taken in at a limit of 64 KiB when nobody reads (the program's own share)");
{
  let far!: Socket;
  const server = createServer((s) => { far = s; s.on("error", () => {}); s.pause(); });
  const slow = await startDelay({ listenPort: 0, targetPort: await listen(server), maxBufferedBytes: 64 * 1024, delayMsPerDirection: 60_000 });
  const c = connect({ host: HOST, port: slow.port }).on("error", () => {});
  await once(c, "connect");
  const m0 = process.memoryUsage().arrayBuffers;
  for (let i = 0; i < 480; i++) c.write(Buffer.alloc(65_536));
  await sleep(400);
  console.log(`left the sender: ${c.bytesWritten - c.writableLength} bytes (kernel buffers included); array buffers in all grew by ${((process.memoryUsage().arrayBuffers - m0) / 1e6).toFixed(1)} MB, about 31 of them the sender's own`);
  c.destroy(); far?.destroy();
  await slow.close();
  server.close();
}

console.log("--- 5. a sender that leaves with a reset while the program has stopped reading");
{
  let far!: Socket;
  const server = createServer((s) => { far = s; s.on("error", () => {}); });
  const slow = await startDelay({ listenPort: 0, targetPort: await listen(server), maxBufferedBytes: 1000, delayMsPerDirection: 1500 });
  const c = connect({ host: HOST, port: slow.port }).on("error", () => {});
  await once(c, "connect");
  await sleep(50);
  const t = performance.now();
  let how = "";
  far.resume().on("end", () => (how += " end")).on("error", (e: NodeJS.ErrnoException) => (how += ` ${e.code}`));
  const gone = once(far, "close").catch(() => {});
  c.write(Buffer.alloc(5_000_000));
  await sleep(100);
  c.resetAndDestroy();
  await Promise.race([gone, sleep(6000)]);
  console.log(`the target saw it after ${(performance.now() - t - 100).toFixed(0)} ms:${how || " nothing"}`);
  far.destroy();
  await slow.close();
  server.close();
}

console.log("--- 6. odd values for listenPort, targetPort and the numbers (only loopback addresses are tried)");
const any = (v: unknown) => v as never;
for (const [name, options] of [
  ["listenPort {port:0,host:127.0.0.2}", { listenPort: any({ port: 0, host: "127.0.0.2" }), targetPort: 9 }],
  ["listenPort undefined", { listenPort: any(undefined), targetPort: 9 }],
  ["listenPort null", { listenPort: any(null), targetPort: 9 }],
  ["listenPort NaN", { listenPort: NaN, targetPort: 9 }],
  ["listenPort -1", { listenPort: -1, targetPort: 9 }],
  ["listenPort 70000", { listenPort: 70_000, targetPort: 9 }],
  ["listenPort 0.5", { listenPort: 0.5, targetPort: 9 }],
  ["targetPort '9'", { listenPort: 0, targetPort: any("9") }],
  ["listenHost ''", { listenPort: 0, targetPort: 9, listenHost: "" }],
  ["listenHost null", { listenPort: 0, targetPort: 9, listenHost: any(null) }],
  ["listenHost ::1", { listenPort: 0, targetPort: 9, listenHost: "::1" }],
  ["listenHost 127.0.0.1 with a space", { listenPort: 0, targetPort: 9, listenHost: "127.0.0.1 " }],
  ["delay '150' (text)", { listenPort: 0, targetPort: 9, delayMsPerDirection: any("150") }],
  ["maxBufferedBytes Infinity", { listenPort: 0, targetPort: 9, maxBufferedBytes: Infinity }],
] as const) {
  try {
    const slow = await startDelay(options as Parameters<typeof startDelay>[0]);
    const server = process.getActiveResourcesInfo().filter((n) => n === "TCPServerWrap").length;
    let reached = "";
    for (const host of ["127.0.0.1", "127.0.0.2"]) {
      const s = connect({ host, port: slow.port });
      reached += await new Promise<string>((r) => s.once("connect", () => r(` ${host}`)).once("error", () => r("")));
      s.destroy();
    }
    console.log(`${name}: ACCEPTED, port ${slow.port ? "set" : slow.port}, listeners ${server}, reachable at${reached || " nothing"}`);
    await slow.close();
  } catch (error) {
    console.log(`${name}: refused (${(error as Error).message.slice(0, 90)})`);
  }
}

console.log("--- 7. a delay given as text: is it applied?");
{
  const server = createServer((s) => { s.on("error", () => {}); s.pipe(s); });
  const slow = await startDelay({ listenPort: 0, targetPort: await listen(server), delayMsPerDirection: any("150"), handshakeDelay: false });
  const s = connect({ host: HOST, port: slow.port });
  await once(s, "connect");
  const t = performance.now();
  s.write("x");
  await Promise.race([once(s, "data"), sleep(2000)]);
  console.log(`round trip ${(performance.now() - t).toFixed(0)} ms, expected 300`);
  s.destroy();
  await slow.close();
  server.close();
}
await sleep(6500); // the two race timers of steps 5 and 7 are this probe's own
console.log(`handles at the end: ${handles()}`);
