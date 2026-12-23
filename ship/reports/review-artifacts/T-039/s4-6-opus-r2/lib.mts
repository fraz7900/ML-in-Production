// Review helpers (T-039 S4.6, Opus R2). Loopback only.
import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";
import { startDelay as original, type DelayOptions } from "../../projects/yaarian/scripts/phone-test-delay.ts";

export const HOST = "127.0.0.1";
const module = process.env.DELAY_COPY ? await import(process.env.DELAY_COPY) : { startDelay: original };
export const startDelay = module.startDelay as typeof original;
const undo: Array<() => unknown> = [];

export const listen = async (server: Server): Promise<number> => {
  await once(server.listen(0, HOST), "listening");
  undo.push(() => server.close());
  return (server.address() as AddressInfo).port;
};

export interface Lane {
  near: Socket;
  far: Socket;
}

/** One instance with `count` ports; one open connection on each. */
export async function lanes(count: number, options: Partial<DelayOptions> = {}) {
  const accepted: Array<Promise<Socket>> = [];
  const ports = [];
  for (let i = 0; i < count; i++) {
    let take!: (s: Socket) => void;
    accepted.push(new Promise<Socket>((r) => (take = r)));
    ports.push({ listenPort: 0, targetPort: await listen(createServer({ allowHalfOpen: true }, (s) => take(s.on("error", () => {})))) });
  }
  const slow = await startDelay({ ports, handshakeDelay: false, ...options });
  const out: Lane[] = [];
  for (let i = 0; i < count; i++) {
    const near = connect({ host: HOST, port: slow.ports[i]!, allowHalfOpen: true }).on("error", () => {});
    near.setNoDelay(true);
    const far = await accepted[i]!;
    far.setNoDelay(true);
    undo.push(() => { near.destroy(); far.destroy(); });
    out.push({ near, far });
  }
  undo.push(() => slow.close());
  return { slow, lanes: out };
}

/** Notes [time, total bytes] for everything that arrives. */
export function log(socket: Socket): Array<[number, number]> {
  const seen: Array<[number, number]> = [];
  let total = 0;
  socket.on("data", (d: Buffer) => seen.push([performance.now(), (total += d.length)]));
  return seen;
}
export const total = (seen: Array<[number, number]>) => seen.at(-1)?.[1] ?? 0;
/** When the byte number `n` (from 1) arrived. */
export const when = (seen: Array<[number, number]>, n: number) => seen.find(([, bytes]) => bytes >= n)?.[0] ?? NaN;

export const stats = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b);
  const q = (p: number) => (s[Math.min(s.length - 1, Math.floor(p * s.length))] ?? NaN).toFixed(1);
  return `min ${q(0)} med ${q(0.5)} p95 ${q(0.95)} max ${q(1)}`;
};
export async function end(): Promise<void> {
  for (const f of undo.splice(0).reverse()) await f();
}
