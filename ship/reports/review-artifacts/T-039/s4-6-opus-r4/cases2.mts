// Single cases of this round on the virtual clock: case | by the documented rule | head | f855b866
import { at, open, reset, run, servers, type Socket } from "./fakenet.mts";
import * as head from "./sim-head.mts";
import * as old from "./sim-old.mts";

type Conn = { near: Socket; far: Socket };
async function start(program: typeof head, delay: number, rate: number | null, handshakeDelay = false) {
  reset();
  const link = await program.startDelay({
    ports: [{ listenPort: 0, targetPort: 9 }], delayMsPerDirection: delay, bytesPerSecondPerDirection: rate, handshakeDelay,
  });
  return { link, conn: (): Conn => open(servers.at(-1)!) };
}
const last = (socket: Socket) => (socket.got.length ? socket.got.at(-1)!.at : NaN);
const up = (c: Conn, n: number) => c.near.emit("data", Buffer.alloc(n));

const cases: Array<[string, string, (p: typeof head) => Promise<number[]>]> = [
  ["waiting, not booked: delay 1,000 -> 0 at 5, hold 10..30, 1 B sent at 0, no rate", "30", async (p) => {
    const { link, conn } = await start(p, 1000, null); const a = conn();
    at(0, () => up(a, 1)); at(5, () => link.set({ delayMsPerDirection: 0 })); at(10, () => link.hold(0.02)); run(1e6); return [last(a.far)];
  }],
  ["the same, delay lowered during the hold 10..110", "110", async (p) => {
    const { link, conn } = await start(p, 1000, null); const a = conn();
    at(0, () => up(a, 1)); at(10, () => link.hold(0.1)); at(50, () => link.set({ delayMsPerDirection: 0 })); run(1e6); return [last(a.far)];
  }],
  ["the same, and 1 B more on that connection at 200", "200", async (p) => {
    const { link, conn } = await start(p, 1000, null); const a = conn();
    at(0, () => up(a, 1)); at(10, () => link.hold(0.1)); at(50, () => link.set({ delayMsPerDirection: 0 })); at(200, () => up(a, 1)); run(1e6); return [last(a.far)];
  }],
  ["RTT 1,000 -> 0 during a hold 100..5100 (at 3000), handshake not over, 1 B at 0", "5100", async (p) => {
    const { link, conn } = await start(p, 500, null, true); let a!: Conn;
    at(0, () => { a = conn(); up(a, 1); }); at(100, () => link.hold(5)); at(3000, () => link.set({ delayMsPerDirection: 0 })); run(1e6); return [last(a.far)];
  }],
  ["quiet link, delay 1,000, hold 0..20, delay -> 0 at 30, 800 B at 40 at 16,000 B/s", "90", async (p) => {
    const { link, conn } = await start(p, 1000, 16_000); const a = conn();
    at(0, () => link.hold(0.02)); at(30, () => link.set({ delayMsPerDirection: 0 })); at(40, () => up(a, 800)); run(1e6); return [last(a.far)];
  }],
  ["POINT 4, no hold: delay 0, 16,000 B at 0 at 16,000 B/s, rate -> 1,000,000 at 100", "real link about 114", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const a = conn();
    at(0, () => up(a, 16_000)); at(100, () => link.set({ bytesPerSecondPerDirection: 1_000_000 })); run(1e6); return [last(a.far)];
  }],
  ["POINT 4, no hold: delay 500, 16,000 B at 0 at 16,000 B/s, rate -> 1,000,000 at 499", "real link about 1007", async (p) => {
    const { link, conn } = await start(p, 500, 16_000); const a = conn();
    at(0, () => up(a, 16_000)); at(499, () => link.set({ bytesPerSecondPerDirection: 1_000_000 })); run(1e6); return [last(a.far)];
  }],
  ["POINT 4, no hold: delay 500, the same, limit taken away at 499", "real link about 999", async (p) => {
    const { link, conn } = await start(p, 500, 16_000); const a = conn();
    at(0, () => up(a, 16_000)); at(499, () => link.set({ bytesPerSecondPerDirection: null })); run(1e6); return [last(a.far)];
  }],
  ["no hold, rate lowered: delay 500, 16,000 B at 0 at 1,000,000 B/s, rate -> 16,000 at 499", "real link 516", async (p) => {
    const { link, conn } = await start(p, 500, 1_000_000); const a = conn();
    at(0, () => up(a, 16_000)); at(499, () => link.set({ bytesPerSecondPerDirection: 16_000 })); run(1e6); return [last(a.far)];
  }],
  ["rate lowered 1 ms AFTER a hold 10..510, six connections of 50,000 B, 1,000,000 -> 16,000", "booked pieces keep their rate: 810", async (p) => {
    const { link, conn } = await start(p, 0, 1_000_000); const c = Array.from({ length: 6 }, conn);
    at(0, () => { for (const x of c) up(x, 50_000); }); at(10, () => link.hold(0.5)); at(511, () => link.set({ bytesPerSecondPerDirection: 16_000 }));
    run(1e6); return [Math.max(...c.map((x) => last(x.far)))];
  }],
  ["rate raised, then lowered again during one hold 10..510: 800 B, 16,000 -> 1e6 -> 1,000", "1310", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const a = conn();
    at(0, () => up(a, 800)); at(10, () => link.hold(0.5)); at(100, () => link.set({ bytesPerSecondPerDirection: 1e6 })); at(200, () => link.set({ bytesPerSecondPerDirection: 1000 }));
    run(1e6); return [last(a.far)];
  }],
  ["limit away and back during one hold 10..510: 800 B, 16,000 -> none -> 1,000", "1310", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const a = conn();
    at(0, () => up(a, 800)); at(10, () => link.hold(0.5)); at(100, () => link.set({ bytesPerSecondPerDirection: null })); at(200, () => link.set({ bytesPerSecondPerDirection: 1000 }));
    run(1e6); return [last(a.far)];
  }],
  ["cut off in the hold, both others booked behind it: 3 x 800 B, first gone at 200", "560,610", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const c = [conn(), conn(), conn()];
    at(0, () => { for (const x of c) up(x, 800); }); at(10, () => link.hold(0.5)); at(200, () => c[0]!.near.emit("error", new Error("reset")));
    run(1e6); return [last(c[1]!.far), last(c[2]!.far)];
  }],
  ["plain 5 s hold, delay 150, 300 B sent before, during and after (0, 2000, 6000)", "5250,5250,6150", async (p) => {
    const { link, conn } = await start(p, 150, null); const c = [conn(), conn(), conn()];
    at(0, () => up(c[0]!, 300)); at(100, () => link.hold(5)); at(2000, () => up(c[1]!, 300)); at(6000, () => up(c[2]!, 300));
    run(1e6); return c.map((x) => last(x.far));
  }],
];
console.log("case | rule | head | f855b866");
for (const [name, model, play] of cases) {
  const shown = async (p: typeof head) => (await play(p)).map((x) => x.toFixed(0)).join(",");
  console.log(`${name} | ${model} | ${await shown(head)} | ${await shown(old as never)}`);
}
