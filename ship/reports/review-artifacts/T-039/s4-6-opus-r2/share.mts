// Review probe (T-039 S4.6, Opus R2): ports that share one rate limit. Loopback only.
import { setTimeout as sleep } from "node:timers/promises";
import { end, lanes, log, startDelay, stats, total, when } from "./lib.mts";
import type { Socket } from "node:net";

/** Sends `size` bytes every 20 ms until stopped, like sound. Returns the sending times. */
function sound(socket: Socket, size: number) {
  const sent: number[] = [];
  const start = performance.now();
  const timer = setInterval(() => {
    while (sent.length * 20 <= performance.now() - start) {
      sent.push(performance.now());
      socket.write(Buffer.alloc(size));
    }
  }, 5);
  return { sent, stop: () => clearInterval(timer) };
}

console.log("--- 561: three ports, all busy, 16,000 bytes/s for the phone");
{
  const { lanes: l } = await lanes(3, { bytesPerSecondPerDirection: 16_000 });
  const logs = l.map((x) => log(x.far));
  const back = log(l[0]!.near);
  const t = performance.now();
  for (const x of l) x.near.write(Buffer.alloc(100_000));
  l[0]!.far.write(Buffer.alloc(100_000)); // the other direction has its own limit
  await sleep(3000);
  const s = (performance.now() - t) / 1000;
  console.log(`up ${logs.map((g) => (total(g) / s).toFixed(0)).join(" + ")} = ${(logs.reduce((n, g) => n + total(g), 0) / s).toFixed(0)} bytes/s; down ${(total(back) / s).toFixed(0)}`);
  await end();
}

console.log("--- 563: one message of N bytes at 16,000 bytes/s, one way 0");
for (const n of [100, 400, 800, 1600, 8000]) {
  const { lanes: [a] } = await lanes(1, { bytesPerSecondPerDirection: 16_000 });
  const seen = log(a!.far);
  const t = performance.now();
  a!.near.write(Buffer.alloc(n));
  while (total(seen) < n) await sleep(1);
  console.log(`N ${n}: ${(when(seen, n) - t).toFixed(1)} ms, never before ${(n / 16).toFixed(1)}`);
  await end();
}

console.log("--- 564: 300 bytes on port 2 while port 1 sends without pause, 16,000 bytes/s, 12 times");
{
  const { lanes: [bulk, small] } = await lanes(2, { bytesPerSecondPerDirection: 16_000 });
  const seen = log(small!.far);
  bulk!.near.write(Buffer.alloc(150_000));
  await sleep(200);
  const waits: number[] = [];
  for (let i = 1; i <= 12; i++) {
    const t = performance.now();
    small!.near.write(Buffer.alloc(300));
    while (total(seen) < 300 * i) await sleep(1);
    waits.push(when(seen, 300 * i) - t);
    await sleep(37);
  }
  console.log(stats(waits));
  await end();
}

console.log("--- a. sound (160 bytes each 20 ms = 8,000 bytes/s) and one signalling message of 3,000 bytes after 1.5 s");
for (const rate of [32_000, 16_000, 10_000, 6_000]) {
  const { lanes: [voice, signal] } = await lanes(2, { bytesPerSecondPerDirection: rate });
  const heard = log(voice!.far), got = log(signal!.far);
  const talk = sound(voice!.near, 160);
  await sleep(1500);
  const backlog = talk.sent.length * 160 - total(heard);
  const t = performance.now();
  signal!.near.write(Buffer.alloc(3000));
  while (total(got) < 3000) await sleep(1);
  const took = when(got, 3000) - t;
  talk.stop();
  await sleep(300);
  const late = talk.sent.map((at, i) => when(heard, (i + 1) * 160) - at).filter(Number.isFinite);
  console.log(`rate ${rate}: signalling ${took.toFixed(0)} ms (alone ${((3000 / rate) * 1000).toFixed(0)}, half the link each ${((6000 / rate) * 1000).toFixed(0)}, one queue as in a radio ${(((backlog + 3000) / rate) * 1000).toFixed(0)}); sound late ${stats(late)}`);
  await end();
}

console.log("--- b. sound beside a large transfer on another port, for 2.5 s: which share does the sound get?");
for (const rate of [16_000, 32_000, 64_000, 250_000]) {
  const { lanes: [voice, bulk] } = await lanes(2, { bytesPerSecondPerDirection: rate });
  const heard = log(voice!.far), body = log(bulk!.far);
  bulk!.near.write(Buffer.alloc(900_000));
  await sleep(100);
  const talk = sound(voice!.near, 160);
  await sleep(2500);
  talk.stop();
  const passed = total(heard);
  const oldest = performance.now() - talk.sent[Math.floor(passed / 160)]!;
  console.log(`rate ${rate}: sound ${(passed / 2.5).toFixed(0)} of 8000 bytes/s, now ${oldest.toFixed(0)} ms behind; large transfer ${(total(body) / 2.6).toFixed(0)} bytes/s`);
  await end();
}

console.log("--- c. many small pieces at a high rate, alone: 300 pieces of 160 bytes, one each ms");
for (const rate of [null, 200_000, 1_000_000, 10_000_000]) {
  const { lanes: [a] } = await lanes(1, { bytesPerSecondPerDirection: rate, delayMsPerDirection: 50 });
  const seen = log(a!.far);
  const sent: number[] = [];
  for (let i = 0; i < 300; i++) { sent.push(performance.now()); a!.near.write(Buffer.alloc(160)); await sleep(1); }
  while (total(seen) < 48_000) await sleep(2);
  console.log(`rate ${rate}: late beyond the 50 ms: ${stats(sent.map((t, i) => when(seen, (i + 1) * 160) - t - 50))}; one piece costs ${rate ? ((160 / rate) * 1000).toFixed(2) : 0} ms`);
  await end();
}

console.log("--- d. a large body at several rates: real speed against the set one");
for (const rate of [16_000, 100_000, 1_000_000, 10_000_000]) {
  const { lanes: [a] } = await lanes(1, { bytesPerSecondPerDirection: rate });
  const seen = log(a!.far);
  const n = rate * 2;
  const t = performance.now();
  a!.near.write(Buffer.alloc(n));
  while (total(seen) < n) await sleep(2);
  console.log(`rate ${rate}: ${(n / ((when(seen, n) - t) / 1000)).toFixed(0)} bytes/s`);
  await end();
}
void startDelay;
