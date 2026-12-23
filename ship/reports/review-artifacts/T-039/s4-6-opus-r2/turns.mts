// Review probe (T-039 S4.6, Opus R2): F-T-039-601. The same runs on the program and on a changed copy in which one turn
// takes all pieces that are due, up to 1/20 s of bytes. Shows that the size of the pieces is the cause. Loopback only.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { startDelay } from "../../projects/yaarian/scripts/phone-test-delay.ts";

const text = readFileSync(new URL("../../projects/yaarian/scripts/phone-test-delay.ts", import.meta.url), "utf8");
const from = "          const bytes = Math.min(size, Math.max(1, Math.floor(rate / PIECES_PER_SECOND)));\n";
const to = `          const most = Math.max(1, Math.floor(rate / PIECES_PER_SECOND));
          let next = queue[1];
          while (size < most && next?.data && Math.max(next.sentAt, shared.holdUntil, notBefore()) + next.delayMs <= now) {
            head.data = Buffer.concat([head.data, next.data]);
            size = head.data.length;
            queue.splice(1, 1);
            next = queue[1];
          }
          const bytes = Math.min(size, most);
`;
if (text.split(from).length !== 2) throw new Error("the line to change was not found once");
mkdirSync(new URL("./copy/", import.meta.url), { recursive: true });
writeFileSync(new URL("./copy/delay.mts", import.meta.url), text.replace(from, () => to));
const copy = (await import("./copy/delay.mts" as string)) as { startDelay: typeof startDelay };

async function two(start: typeof startDelay, rate: number) {
  const accepted: Array<Promise<Socket>> = [];
  const servers = [0, 1].map(() => {
    let take!: (s: Socket) => void;
    accepted.push(new Promise((r) => (take = r)));
    return createServer((s) => take(s.on("error", () => {})));
  });
  const ports = [];
  for (const s of servers) {
    await once(s.listen(0, "127.0.0.1"), "listening");
    ports.push({ listenPort: 0, targetPort: (s.address() as AddressInfo).port });
  }
  const slow = await start({ ports, handshakeDelay: false, bytesPerSecondPerDirection: rate });
  const near = slow.ports.map((port) => connect({ host: "127.0.0.1", port }).on("error", () => {}).setNoDelay(true));
  const far = await Promise.all(accepted);
  const bytes = [0, 0];
  far.forEach((s, i) => s.on("data", (d: Buffer) => (bytes[i]! += d.length)));
  return { near, bytes, end: async () => { await slow.close(); for (const s of [...near, ...far]) s.destroy(); for (const s of servers) s.close(); } };
}

for (const [name, start] of [["program", startDelay], ["changed copy", copy.startDelay]] as const) {
  for (const rate of [32_000, 64_000]) {
    const { near, bytes, end } = await two(start, rate);
    near[1]!.write(Buffer.alloc(900_000)); // the large transfer
    await sleep(100);
    const began = performance.now();
    let sent = 0;
    while (performance.now() - began < 3000) { // sound: 160 bytes for each 20 ms
      while (sent * 20 <= performance.now() - began) { near[0]!.write(Buffer.alloc(160)); sent++; }
      await sleep(5);
    }
    console.log(`${name}, ${rate} bytes/s, 3 s of sound (8,000 bytes/s) beside a large transfer: ${sent * 160 - bytes[0]!} of ${sent * 160} bytes still waiting = ${((sent - bytes[0]! / 160) * 20).toFixed(0)} ms behind`);
    await end();
  }
  { // twenty small signalling messages in 100 ms beside a large transfer
    const { near, bytes, end } = await two(start, 64_000);
    near[1]!.write(Buffer.alloc(900_000));
    await sleep(200);
    const t = performance.now();
    for (let i = 0; i < 20; i++) { near[0]!.write(Buffer.alloc(150)); await sleep(5); }
    while (bytes[0]! < 3000) await sleep(1);
    console.log(`${name}, 64,000 bytes/s, 20 signalling messages of 150 bytes within 100 ms: all there after ${(performance.now() - t).toFixed(0)} ms`);
    await end();
  }
}
