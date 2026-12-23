// Review probe (T-039 S4.6, Opus R1): is the delay the one that was set? Loopback only.
import { once } from "node:events";
import { createServer as createHttp, Agent, request } from "node:http";
import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { fromRoundTrip, startDelay } from "../../projects/yaarian/scripts/phone-test-delay.ts";

const HOST = "127.0.0.1";
const listen = async (s: Server) => {
  await once(s.listen(0, HOST), "listening");
  return (s.address() as AddressInfo).port;
};
const stats = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const q = (p: number) => s[Math.min(s.length - 1, Math.floor(p * s.length))]!.toFixed(1);
  return `min ${q(0)} med ${q(0.5)} p95 ${q(0.95)} max ${q(1)}`;
};

async function pair(oneWay: number, extra: object = {}) {
  let accept!: (s: Socket) => void;
  const got = new Promise<Socket>((r) => (accept = r));
  const server = createServer({ allowHalfOpen: true }, accept);
  const slow = await startDelay({ listenPort: 0, targetPort: await listen(server), delayMsPerDirection: oneWay, handshakeDelay: false, ...extra });
  const near = connect({ host: HOST, port: slow.port });
  near.setNoDelay(true);
  const far = await got;
  far.setNoDelay(true);
  return { slow, near, far, end: async () => { near.destroy(); far.destroy(); await slow.close(); server.close(); } };
}

for (const oneWay of [0, 50, 150, 500]) {
  const p = await pair(oneWay);
  const up: number[] = [], down: number[] = [];
  for (let i = 0; i < (oneWay === 500 ? 8 : 25); i++) {
    for (const [from, to, out] of [[p.near, p.far, up], [p.far, p.near, down]] as const) {
      const t = performance.now();
      from.write("x");
      await once(to, "data");
      out.push(performance.now() - t);
    }
  }
  console.log(`one way ${oneWay} ms: to target ${stats(up)} | back ${stats(down)}`);
  await p.end();
}

// Many small pieces: each piece carries its number; how late is each one against its own sending time?
for (const [gap, label] of [[0, "burst"], [5, "every 5 ms"]] as const) {
  const p = await pair(150);
  const n = 200, size = 8;
  const sent: number[] = [], late: number[] = [];
  let seen = 0;
  p.far.on("data", (d: Buffer) => {
    seen += d.length;
    while (late.length < Math.floor(seen / size)) late.push(performance.now() - sent[late.length]!);
  });
  for (let i = 0; i < n; i++) {
    sent.push(performance.now());
    p.near.write(Buffer.alloc(size, i));
    if (gap) await sleep(gap);
  }
  while (late.length < n) await sleep(5);
  console.log(`200 small pieces, ${label}, one way 150: ${stats(late)} first ${late[0]!.toFixed(1)} last ${late.at(-1)!.toFixed(1)}`);
  await p.end();
}

// Two writes per message, as a header and a body: Nagle with delayed ACK on the program's own sockets?
for (const oneWay of [0, 50]) {
  const p = await pair(oneWay);
  const out: number[] = [];
  for (let i = 0; i < 25; i++) {
    let seen = 0;
    const t = performance.now();
    const all = new Promise<void>((r) => {
      const on = (d: Buffer) => { seen += d.length; if (seen >= 20) { p.far.off("data", on); r(); } };
      p.far.on("data", on);
    });
    p.near.write("header----");
    await sleep(3);
    p.near.write("body------");
    await all;
    out.push(performance.now() - t - 3);
    p.far.write("a"); // the answer
    await once(p.near, "data");
  }
  console.log(`header, 3 ms, body; one way ${oneWay}: ${stats(out)}`);
  await p.end();
}

// Whole HTTP exchanges: a new connection against a kept one.
const http = createHttp((_q, r) => r.end("ok"));
const httpPort = await listen(http);
for (const rtt of [0, 100, 300, 1000]) {
  const slow = await startDelay({ listenPort: 0, targetPort: httpPort, ...fromRoundTrip(rtt) });
  const agent = new Agent({ keepAlive: true, maxSockets: 1 });
  const ask = async () => {
    const t = performance.now();
    const q = request({ host: HOST, port: slow.port, agent }).end();
    const [r] = await once(q, "response");
    r.resume();
    await once(r, "end");
    return performance.now() - t;
  };
  console.log(`HTTP at round trip ${rtt}: new connection ${(await ask()).toFixed(0)} ms, kept ${(await ask()).toFixed(0)} ms, kept ${(await ask()).toFixed(0)} ms`);
  agent.destroy();
  await slow.close();
}
http.close();
