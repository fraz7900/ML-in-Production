// Review probe (T-039 S4.6, Opus R2): the hold as a dead link. Loopback only.
import { once } from "node:events";
import { connect, createServer, type Socket } from "node:net";
import { setTimeout as sleep } from "node:timers/promises";
import { fromRoundTrip } from "../../projects/yaarian/scripts/phone-test-delay.ts";
import { HOST, end, lanes, listen, log, startDelay, total, when } from "./lib.mts";

const show = (name: string, value: number, ideal: number) => console.log(`${name}: ${value.toFixed(0)} ms, by the model ${ideal}${value < ideal - 0.5 ? "  <-- TOO EARLY" : value > ideal + 40 ? "  <-- LATE" : ""}`);

console.log("--- 1. round trip 1000, hold 1 s; times from the start of the hold");
{
  const { slow, lanes: [a, b] } = await lanes(2, fromRoundTrip(1000));
  const up = log(a!.far), down = log(a!.near), other = log(b!.far);
  a!.near.write("1"); // 400 ms before the hold: still on its way when the hold begins
  a!.far.write("1");
  await sleep(400);
  const t = performance.now();
  slow.hold(1);
  await sleep(600);
  a!.near.write("2"); a!.far.write("2"); b!.near.write("2");
  await sleep(700); // 300 ms after the end
  a!.near.write("3");
  while (total(up) < 3) await sleep(1);
  show("sent before, up", when(up, 1) - t, 1500);
  show("sent before, back", when(down, 1) - t, 1500);
  show("sent during, up", when(up, 2) - t, 1500);
  show("sent during, back", when(down, 2) - t, 1500);
  show("sent during, other port", when(other, 1) - t, 1500);
  show("sent 300 ms after", when(up, 3) - t, 1800);
  await end();
}

console.log("--- 2. handshakes: first bytes of new connections, round trip 600, hold 1 s");
{
  const seen = new Map<string, number>();
  const port = await listen(createServer({ allowHalfOpen: true }, (s) => void s.on("error", () => {}).on("data", (d: Buffer) => seen.set(String(d), performance.now()))));
  const slow = await startDelay({ ports: [{ listenPort: 0, targetPort: port }], ...fromRoundTrip(600) });
  const sockets: Socket[] = [];
  const open = (name: string) => { const s = connect({ host: HOST, port: slow.ports[0]! }).on("error", () => {}); s.write(name); sockets.push(s); };
  open("done"); // its handshake is over (600), its first bytes are on their way (until 900)
  await sleep(400);
  open("halfway"); // 300 ms into its handshake
  await sleep(300);
  const t = performance.now();
  slow.hold(1);
  await sleep(500);
  open("during");
  await sleep(600);
  open("after");
  while (seen.size < 4) await sleep(1);
  show("handshake over, bytes under way", seen.get("done")! - t, 1300);
  show("handshake half way", seen.get("halfway")! - t, 1900);
  show("opened during", seen.get("during")! - t, 1900);
  show("opened 100 ms after", seen.get("after")! - t, 2000);
  for (const s of sockets) s.destroy();
  await slow.close();
}

console.log("--- 3. hold and rate limit together: 16,000 bytes at 16,000 bytes/s, hold 1 s begins after 300 ms");
{
  const { slow, lanes: [a] } = await lanes(1, { bytesPerSecondPerDirection: 16_000, delayMsPerDirection: 100 });
  const seen = log(a!.far);
  const start = performance.now();
  a!.near.write(Buffer.alloc(16_000));
  await sleep(300);
  const t = performance.now();
  const before = total(seen);
  slow.hold(1);
  await sleep(950);
  const during = total(seen) - before;
  while (total(seen) < 16_000) await sleep(1);
  const first = seen.find(([, n]) => n > before + during)![0] - t;
  show(`bytes before ${before}, during ${during}; first after`, first, 1000 + 100 + 50);
  show("last", when(seen, 16_000) - t, 1000 + 100 + (16_000 - before - during) / 16);
  void start;
  await end();
}

console.log("--- 4. an end (FIN) under way when the hold begins; round trip 400, hold 0.5 s");
{
  const { slow, lanes: [a] } = await lanes(1, fromRoundTrip(400));
  a!.near.end("x");
  a!.far.resume();
  await sleep(100);
  const t = performance.now();
  slow.hold(0.5);
  await once(a!.far, "end");
  show("end arrives", performance.now() - t, 700);
  await end();
}

console.log("--- 5. a reset during a hold");
{
  const { slow, lanes: [a] } = await lanes(1, fromRoundTrip(400));
  slow.hold(1);
  const t = performance.now();
  const gone = once(a!.far.resume(), "close").catch(() => {});
  a!.near.resetAndDestroy();
  await gone;
  console.log(`the target sees it after ${(performance.now() - t).toFixed(0)} ms (a dead link would show nothing before 1200)`);
  await end();
}

console.log("--- 6. second hold at once after the first, and one hold while another runs");
{
  const { slow, lanes: [a] } = await lanes(1, fromRoundTrip(200));
  const seen = log(a!.far);
  const t = performance.now();
  slow.hold(0.3);
  a!.near.write("x"); // due at 400
  await sleep(350);
  slow.hold(0.3); // the byte is under way again: it must wait for 650 + 100
  try { slow.hold(0.1); console.log("ACCEPTED a hold inside a hold"); } catch (error) { console.log((error as Error).message); }
  while (total(seen) < 1) await sleep(1);
  show("the byte", when(seen, 1) - t, 750);
  await end();
}
