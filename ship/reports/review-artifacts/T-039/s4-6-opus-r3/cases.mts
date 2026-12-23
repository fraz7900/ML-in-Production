// Single cases on the virtual clock, head against the version before the last pass (45ba7e6d).
import { at, open, reset, run, servers, type Socket } from "./fakenet.mts";
import * as head from "./sim-head.mts";
import * as old from "./sim-old.mts";

type Link = Awaited<ReturnType<typeof head.startDelay>>;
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
const down = (c: Conn, n: number) => c.far.emit("data", Buffer.alloc(n));

const cases: Array<[string, string, (p: typeof head) => Promise<number[]>]> = [
  ["581: 800 B at 0, hold 10..30", "80", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const a = conn();
    at(0, () => up(a, 800)); at(10, () => link.hold(0.02)); run(1e5); return [last(a.far)];
  }],
  ["hold shorter, with delay 10: 800 B down, hold 25..45", "105", async (p) => {
    const { link, conn } = await start(p, 10, 16_000); const a = conn();
    at(0, () => down(a, 800)); at(25, () => link.hold(0.02)); run(1e5); return [last(a.near)];
  }],
  ["hold longer than the piece: 800 B at 0, hold 10..510", "560", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const a = conn();
    at(0, () => up(a, 800)); at(10, () => link.hold(0.5)); run(1e5); return [last(a.far)];
  }],
  ["hold begins before the bytes: hold 0..100, 800 B at 50", "150", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const a = conn();
    at(0, () => link.hold(0.1)); at(50, () => up(a, 800)); run(1e5); return [last(a.far)];
  }],
  ["hold begins after the bytes arrived", "50", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const a = conn();
    at(0, () => up(a, 800)); at(60, () => link.hold(0.1)); run(1e5); return [last(a.far)];
  }],
  ["two holds: 10..30 and 30..50 (back to back)", "100", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const a = conn();
    at(0, () => up(a, 800)); at(10, () => link.hold(0.02)); at(30, () => link.hold(0.02)); run(1e5); return [last(a.far)];
  }],
  ["two holds: 10..30 and 60..80", "130", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const a = conn();
    at(0, () => up(a, 800)); at(10, () => link.hold(0.02)); at(60, () => link.hold(0.02)); run(1e5); return [last(a.far)];
  }],
  ["3 up + 2 down, 800 B each, delay 100, hold 120..140: ends of each", "290,340,390 290,340", async (p) => {
    const { link, conn } = await start(p, 100, 16_000); const c = [conn(), conn(), conn()];
    at(0, () => { for (const x of c) up(x, 800); down(c[0]!, 800); down(c[1]!, 800); });
    at(120, () => link.hold(0.02)); run(1e5);
    return [last(c[0]!.far), last(c[1]!.far), last(c[2]!.far), last(c[0]!.near), last(c[1]!.near)];
  }],
  ["one of two is cut off during the hold (10..510 cut 200): the other", "560", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const a = conn(); const b = conn();
    at(0, () => { up(a, 800); up(b, 800); }); at(10, () => link.hold(0.5)); at(200, () => a.near.emit("error", new Error("reset")));
    run(1e5); return [last(b.far)];
  }],
  ["20 cut off during the hold (10..510): the one that stays", "560", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const gone = Array.from({ length: 20 }, conn); const b = conn();
    at(0, () => { for (const g of gone) up(g, 800); up(b, 800); }); at(10, () => link.hold(0.5));
    at(200, () => { for (const g of gone) g.near.emit("error", new Error("reset")); });
    run(1e5); return [last(b.far)];
  }],
  ["rate falls 16,000 -> 1,000 during a hold 10..510: 800 B", "1310", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const a = conn();
    at(0, () => up(a, 800)); at(10, () => link.hold(0.5)); at(200, () => link.set({ bytesPerSecondPerDirection: 1000 }));
    run(1e5); return [last(a.far)];
  }],
  ["rate falls 1,000,000 -> 16,000 just before a 5 s hold: 50,000 B", "8130", async (p) => {
    const { link, conn } = await start(p, 0, 1_000_000); const a = conn();
    at(0, () => up(a, 50_000)); at(5, () => { link.set({ bytesPerSecondPerDirection: 16_000 }); link.hold(5); });
    run(1e5); return [last(a.far)];
  }],
  ["the same with six connections (LiveKit, API): last end", "23755", async (p) => {
    const { link, conn } = await start(p, 0, 1_000_000); const c = Array.from({ length: 6 }, conn);
    at(0, () => { for (const x of c) up(x, 50_000); }); at(5, () => { link.set({ bytesPerSecondPerDirection: 16_000 }); link.hold(5); });
    run(1e5); return [Math.max(...c.map((x) => last(x.far)))];
  }],
  ["rate falls 1,000,000 -> 16,000, no hold, 50,000 B half way", "about 1600", async (p) => {
    const { link, conn } = await start(p, 0, 1_000_000); const a = conn();
    at(0, () => up(a, 50_000)); at(25, () => link.set({ bytesPerSecondPerDirection: 16_000 }));
    run(1e5); return [last(a.far)];
  }],
  ["rate rises 100 -> 16,000 during a hold 10..510: 800 B", "560", async (p) => {
    const { link, conn } = await start(p, 0, 100); const a = conn();
    at(0, () => up(a, 800)); at(10, () => link.hold(0.5)); at(200, () => link.set({ bytesPerSecondPerDirection: 16_000 }));
    run(1e5); return [last(a.far)];
  }],
  ["limit taken away during a hold 10..510: 800 B", "510", async (p) => {
    const { link, conn } = await start(p, 0, 16_000); const a = conn();
    at(0, () => up(a, 800)); at(10, () => link.hold(0.5)); at(200, () => link.set({ bytesPerSecondPerDirection: null }));
    run(1e5); return [last(a.far)];
  }],
  ["delay 1,000 -> 0 with a piece booked, hold 1010..1030, another connection sends 800 B at 1040", "1090", async (p) => {
    const { link, conn } = await start(p, 1000, 16_000); const a = conn(); const b = conn();
    at(0, () => up(a, 800)); at(500, () => link.set({ delayMsPerDirection: 0 })); at(1010, () => link.hold(0.02));
    at(1040, () => up(b, 800)); run(1e5); return [last(b.far)];
  }],
  ["handshake not over: RTT 1000, 800 B at 0, hold 900..1100", "2650", async (p) => {
    const { link, conn } = await start(p, 500, 16_000, true); let a!: Conn;
    at(0, () => { a = conn(); up(a, 800); }); at(900, () => link.hold(0.2)); run(1e5); return [last(a.far)];
  }],
  ["handshake over, piece booked: RTT 1000, 800 B at 0, hold 1520..1540", "2090", async (p) => {
    const { link, conn } = await start(p, 500, 16_000, true); let a!: Conn;
    at(0, () => { a = conn(); up(a, 800); }); at(1520, () => link.hold(0.02)); run(1e5); return [last(a.far)];
  }],
];
console.log("case | model | head | 45ba7e6d");
for (const [name, model, play] of cases) {
  const shown = async (p: typeof head) => (await play(p)).map((x) => x.toFixed(0)).join(",");
  console.log(`${name} | ${model} | ${await shown(head)} | ${await shown(old as never)}`);
}
export type { Link };
