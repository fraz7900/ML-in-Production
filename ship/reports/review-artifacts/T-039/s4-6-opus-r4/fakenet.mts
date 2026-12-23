// Virtual clock and in-memory sockets. No real time and no real network: results are exact and repeatable.
import { EventEmitter } from "node:events";

interface Timer { at: number; id: number; run: () => void }
export const clock = {
  now: 0,
  late: () => 0, // extra lateness of a timer in ms (a busy computer)
  timers: [] as Timer[],
  id: 0,
};
globalThis.performance = { now: () => clock.now } as never;
globalThis.setTimeout = ((run: () => void, ms: number) => {
  const timer = { at: clock.now + Math.max(1, ms) + clock.late(), id: ++clock.id, run };
  clock.timers.push(timer);
  return timer;
}) as never;
globalThis.clearTimeout = ((timer: Timer | undefined) => {
  clock.timers = clock.timers.filter((other) => other !== timer);
}) as never;
/** Runs everything that is due up to `until`. */
export function run(until: number): void {
  for (;;) {
    const next = clock.timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at || a.id - b.id)[0];
    if (!next) break;
    clock.timers = clock.timers.filter((t) => t !== next);
    clock.now = Math.max(clock.now, next.at);
    next.run();
  }
  clock.now = Math.max(clock.now, until);
}
export const at = (time: number, action: () => void) => void clock.timers.push({ at: time, id: ++clock.id, run: action });
export function reset(): void {
  clock.now = 0;
  clock.timers = [];
  clock.late = () => 0;
}

export class Socket extends EventEmitter {
  got: Array<{ at: number; data: Buffer }> = [];
  endedAt = -1;
  destroyed = false;
  connecting = false;
  setNoDelay() { return this; }
  pause() { return this; }
  resume() { return this; }
  write(data: Buffer) {
    if (this.destroyed) return false;
    this.got.push({ at: clock.now, data: Buffer.from(data) });
    return true;
  }
  end() { this.endedAt = clock.now; return this; }
  destroy() {
    if (this.destroyed) return this;
    this.destroyed = true;
    this.emit("close");
    return this;
  }
  resetAndDestroy() { return this.destroy(); }
}
export type AddressInfo = { port: number };
type Handler = (near: Socket) => void;
export const servers: Server[] = [];
export const fars: Socket[] = [];
export class Server extends EventEmitter {
  constructor(readonly handler: Handler) { super(); }
  listen() { queueMicrotask(() => this.emit("listening")); servers.push(this); return this; }
  address() { return { port: 1 }; }
  close(done: () => void) { done(); }
}
export const createServer = (_: object, handler: Handler) => new Server(handler);
export const connect = () => { const far = new Socket(); fars.push(far); return far; };
/** A new connection through the program: the phone's end and the server's end, as the program sees them. */
export function open(server: Server) {
  const near = new Socket();
  server.handler(near);
  return { near, far: fars.at(-1)! };
}
