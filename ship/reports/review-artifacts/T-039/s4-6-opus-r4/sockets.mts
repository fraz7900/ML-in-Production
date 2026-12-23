// Real sockets on 127.0.0.1, head only: the cases of 661 and 662, the new cases of this round, and bytes with changing settings.
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { loadavg } from "node:os";
import { setTimeout as sleep } from "node:timers/promises";
import { startDelay } from "./real-head.mts";

const host = "127.0.0.1";
async function make(count: number, options: object) {
  const fars: Socket[] = [];
  const server = createServer({ allowHalfOpen: true }, (s) => { s.on("error", () => {}); fars.push(s); });
  await once(server.listen(0, host), "listening");
  const link = await startDelay({ ports: [{ listenPort: 0, targetPort: (server.address() as AddressInfo).port }], handshakeDelay: false, ...options });
  const nears: Socket[] = [];
  for (let i = 0; i < count; i++) {
    nears.push(connect({ port: link.ports[0]!, host, allowHalfOpen: true }).on("error", () => {}).setNoDelay(true));
    while (fars.length <= i) await sleep(1);
  }
  return { link, nears, fars, end: async () => { for (const s of [...nears, ...fars]) s.destroy(); await link.close(); server.close(); } };
}
const got = (s: Socket, n: number) => new Promise<number>((ok) => { let seen = 0; s.on("data", (d) => { seen += d.length; if (seen >= n) ok(performance.now()); }); });
const say = (name: string, rule: string, x: number) => console.log(`${name} | rule ${rule} | ${x.toFixed(1)} ms (load ${loadavg()[0]!.toFixed(1)})`);

const parts: Record<string, () => Promise<void>> = {
  async settings() {
    for (let round = 0; round < 2; round++) {
      {
        const m = await make(6, { bytesPerSecondPerDirection: 1_000_000 });
        const all = m.fars.map((f) => got(f, 5000));
        for (const n of m.nears) n.write(Buffer.alloc(5000));
        m.link.hold(0.3); const end = performance.now() + 300;
        await sleep(50); m.link.set({ bytesPerSecondPerDirection: 16_000 });
        say("661: six connections, 5,000 B each, 1,000,000 -> 16,000 in the hold", "at least 1875", Math.max(...(await Promise.all(all))) - end); await m.end();
      }
      {
        const m = await make(2, { bytesPerSecondPerDirection: 16_000 });
        const other = got(m.fars[1]!, 800);
        m.nears[0]!.write(Buffer.alloc(800)); m.nears[1]!.write(Buffer.alloc(800));
        await sleep(10); m.link.hold(0.3); const end = performance.now() + 300;
        await sleep(50); m.nears[0]!.resetAndDestroy();
        say("662a: one of two cut off in the hold", "50", (await other) - end); await m.end();
      }
      {
        const m = await make(1, { delayMsPerDirection: 1000 });
        const last = got(m.fars[0]!, 1);
        const start = performance.now(); m.nears[0]!.write("x");
        await sleep(10); m.link.set({ delayMsPerDirection: 0 }); m.link.hold(0.02);
        say("941: waiting byte, delay 1,000 -> 0 at 10, hold 10..30", "about 30", (await last) - start); await m.end();
      }
      {
        const m = await make(1, { delayMsPerDirection: 1000, bytesPerSecondPerDirection: 16_000 });
        const start = performance.now(); m.link.hold(0.02); await sleep(30); m.link.set({ delayMsPerDirection: 0 });
        const last = got(m.fars[0]!, 800); m.nears[0]!.write(Buffer.alloc(800));
        say("942: quiet link, hold 0..20, delay 1,000 -> 0 at 30, then 800 B", "about 80", (await last) - start); await m.end();
      }
      {
        const m = await make(1, { delayMsPerDirection: 500, bytesPerSecondPerDirection: 16_000 });
        const last = got(m.fars[0]!, 16_000);
        const start = performance.now(); m.nears[0]!.write(Buffer.alloc(16_000));
        await sleep(450); m.link.set({ bytesPerSecondPerDirection: 1_000_000 });
        say("point 4: 16,000 B, delay 500, 16,000 -> 1,000,000 B/s at 450, no hold", "a real link about 960", (await last) - start); await m.end();
      }
    }
  },
  async bytes() {
    const m = await make(4, { bytesPerSecondPerDirection: 2_000_000, delayMsPerDirection: 5 });
    const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    const flows = m.nears.flatMap((n, i) => [[n, m.fars[i]!], [m.fars[i]!, n]] as Array<[Socket, Socket]>);
    let holds = 0; let on = true;
    const results = Promise.all(flows.map(async ([from, to]) => {
      const body = randomBytes(1_000_000 + Math.floor(Math.random() * 1000));
      const parts: Buffer[] = []; to.on("data", (d) => parts.push(d)); const over = once(to, "end");
      for (let i = 0; i < body.length; ) { const n = 1 + Math.floor(Math.random() * 60_000); from.write(body.subarray(i, i + n)); i += n; if (Math.random() < 0.2) await sleep(3); }
      from.end(); await over;
      return hash(Buffer.concat(parts)) === hash(body);
    })).finally(() => { on = false; });
    while (on) {
      try { m.link.hold(0.002 + Math.random() * 0.05); holds++; } catch { /* one is running */ }
      await sleep(Math.random() * 40);
      m.link.set({ bytesPerSecondPerDirection: [500_000, 2_000_000, 10_000_000, null][Math.floor(Math.random() * 4)]!, delayMsPerDirection: Math.floor(Math.random() * 20) });
      await sleep(Math.random() * 60);
    }
    console.log(`bytes: ${flows.length} streams of 1 MB, ${holds} holds, all equal: ${(await results).every(Boolean)}`); await m.end();
  },
  async plain() {
    const times: number[] = [];
    const m = await make(1, { delayMsPerDirection: 150 });
    m.fars[0]!.on("data", (d) => m.fars[0]!.write(d));
    for (let i = 0; i < 20; i++) { const start = performance.now(); m.nears[0]!.write("x"); await once(m.nears[0]!, "data"); times.push(performance.now() - start); }
    times.sort((a, b) => a - b);
    console.log(`plain round trip of 300 ms, 20 times: ${times[0]!.toFixed(1)} / ${times[10]!.toFixed(1)} / ${times[19]!.toFixed(1)} ms`);
    const start = performance.now(); m.link.hold(5); await sleep(1000); m.nears[0]!.write("y"); await once(m.nears[0]!, "data");
    say("5 s hold, round trip 300, sent 1 s into it", "5300 from its start", performance.now() - start); await m.end();
  },
};
await parts[process.argv[2]!]!();
process.exit(0);
