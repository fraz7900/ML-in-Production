// Review probe (T-039 S4.6, Opus R1): the rate limit and the hold. Loopback only.
import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { fromRoundTrip, startDelay } from "../../projects/yaarian/scripts/phone-test-delay.ts";

const HOST = "127.0.0.1";
const listen = async (s: Server) => {
  await once(s.listen(0, HOST), "listening");
  return (s.address() as AddressInfo).port;
};
const sockets: Socket[] = [];
const servers: Server[] = [];

/** A target that notes when each connection's bytes arrive. The first byte says which connection it is. */
async function sink() {
  const got = new Map<number, { bytes: number; times: Array<[number, number]> }>();
  const server = createServer({ allowHalfOpen: true }, (s) => {
    sockets.push(s.on("error", () => {}));
    let id = -1;
    s.on("data", (d: Buffer) => {
      if (id < 0) id = d[0]!;
      const e = got.get(id) ?? { bytes: 0, times: [] };
      e.bytes += d.length;
      e.times.push([performance.now(), e.bytes]);
      got.set(id, e);
    });
  });
  servers.push(server);
  return { port: await listen(server), got };
}
const open = async (port: number) => {
  const s = connect({ host: HOST, port }).on("error", () => {});
  s.setNoDelay(true);
  sockets.push(s);
  await once(s, "connect");
  return s;
};

console.log("--- 1. one message of N bytes at 16,000 bytes/s, round trip 0 and 300 (ideal = one way + N / rate)");
for (const rtt of [0, 300]) for (const n of [400, 800, 1600, 8000, 32000]) {
  const t = await sink();
  const slow = await startDelay({ listenPort: 0, targetPort: t.port, ...fromRoundTrip(rtt), handshakeDelay: false, bytesPerSecondPerDirection: 16000 });
  const s = await open(slow.port);
  const from = performance.now();
  s.write(Buffer.alloc(n, 1));
  while ((t.got.get(1)?.bytes ?? 0) < n) await sleep(1);
  const took = t.got.get(1)!.times.at(-1)![0] - from;
  console.log(`rtt ${rtt} N ${n}: ${took.toFixed(0)} ms, ideal ${(rtt / 2 + (n / 16000) * 1000).toFixed(0)}`);
  await slow.close();
}

console.log("--- 2. a small message on connection 2 while connection 1 sends without pause (fairness), 16,000 bytes/s");
for (let round = 0; round < 3; round++) {
  const t = await sink();
  const slow = await startDelay({ listenPort: 0, targetPort: t.port, handshakeDelay: false, bytesPerSecondPerDirection: 16000 });
  const bulk = await open(slow.port), small = await open(slow.port);
  bulk.write(Buffer.alloc(80_000, 1)); // 5 s of traffic
  await sleep(300);
  const from = performance.now();
  small.write(Buffer.alloc(300, 2));
  while (!t.got.get(2) && performance.now() - from < 6000) await sleep(1);
  const e = t.got.get(2);
  console.log(`round ${round}: 300 bytes waited ${e ? (e.times[0]![0] - from).toFixed(0) : "> 6000"} ms; the bulk connection had sent ${t.got.get(1)!.bytes} of 80000`);
  await slow.close();
}

console.log("--- 3. as the PR text says: one startDelay per port of one phone, each 16,000 bytes/s: what does the phone get?");
{
  const targets = [await sink(), await sink(), await sink()];
  const slows = await Promise.all(targets.map((t) => startDelay({ listenPort: 0, targetPort: t.port, handshakeDelay: false, bytesPerSecondPerDirection: 16000 })));
  const from = performance.now();
  for (const slow of slows) (await open(slow.port)).write(Buffer.alloc(100_000, 1));
  await sleep(3000);
  const bytes = targets.reduce((sum, t) => sum + (t.got.get(1)?.bytes ?? 0), 0);
  console.log(`${(bytes / ((performance.now() - from) / 1000)).toFixed(0)} bytes/s for one phone, set: 16000`);
  for (const slow of slows) await slow.close();
}

console.log("--- 4. hold(2) with round trip 1000: a message sent 1000 ms into the hold, on an old and on a new connection");
{
  const t = await sink();
  const slow = await startDelay({ listenPort: 0, targetPort: t.port, ...fromRoundTrip(1000) });
  const old = await open(slow.port);
  await sleep(1200);
  const start = performance.now();
  slow.hold(2);
  await sleep(1000);
  old.write(Buffer.alloc(10, 1));
  const fresh = await open(slow.port);
  fresh.write(Buffer.alloc(10, 2));
  while (t.got.size < 2 && performance.now() - start < 6000) await sleep(1);
  for (const [id, name] of [[1, "old"], [2, "new"]] as const) {
    const at = (t.got.get(id)?.times[0]![0] ?? NaN) - start;
    console.log(`${name}: arrives ${at.toFixed(0)} ms after the hold began (hold ends at 2000)`);
  }
  console.log("a link that carries nothing until 2000 would give: old 2500, new 3500 (handshake after the hold, then half a round trip)");
  await slow.close();
}

console.log("--- 5. sound-like traffic: 50 packets of 160 bytes a second over a limit of 6,000 bytes/s (set below the need of 8,000)");
{
  const t = await sink();
  const slow = await startDelay({ listenPort: 0, targetPort: t.port, handshakeDelay: false, bytesPerSecondPerDirection: 6000 });
  const s = await open(slow.port);
  const sent: number[] = [];
  for (let i = 0; i < 300; i++) { sent.push(performance.now()); s.write(Buffer.alloc(160, 1)); await sleep(19); }
  const last = t.got.get(1)!.times.at(-1)!;
  console.log(`after 6 s the newest sound that arrived is ${(last[0] - sent[Math.floor(last[1] / 160) - 1]!).toFixed(0)} ms old and still growing`);
  await slow.close();
}
for (const s of sockets) s.destroy();
for (const s of servers) s.close();
