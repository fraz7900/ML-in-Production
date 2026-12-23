/**
 * A slow link for the phone tests (D-324): TCP forwarding from 127.0.0.1 to 127.0.0.1 with a delay,
 * a rate limit and a one-time hold. The bytes carry sign-in keys and room tokens, so nothing of them
 * is written anywhere.
 */
import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Socket } from "node:net";

const LOOPBACK = "127.0.0.1";
const DEFAULT_MAX_BUFFERED_BYTES = 1024 * 1024; // for each direction of each connection
const SLICES_PER_SECOND = 20;
const MAX_DELAY_MS = 60_000;
const MAX_HOLD_SECONDS = 600;

export interface DelaySettings {
  /** One way. A round trip costs twice this; see fromRoundTrip. */
  delayMsPerDirection: number;
  /** Shared by all connections, counted apart for each direction. null means no limit. */
  bytesPerSecondPerDirection: number | null;
  /** The first bytes to the target wait one round trip more, as after a real TCP handshake. */
  handshakeDelay: boolean;
}

export interface DelayOptions extends Partial<DelaySettings> {
  listenPort: number;
  targetPort: number;
  listenHost?: string;
  targetHost?: string;
  maxBufferedBytes?: number;
}

export interface Delay {
  port: number;
  set(next: Partial<DelaySettings>): void;
  hold(seconds: number): void;
  close(): Promise<void>;
}

export function fromRoundTrip(ms: number): Pick<DelaySettings, "delayMsPerDirection"> {
  return { delayMsPerDirection: ms / 2 };
}

interface Shared {
  settings: DelaySettings;
  holdUntil: number;
  held: boolean;
  readonly maxBufferedBytes: number;
}

/** One direction of the whole program: when its rate limit lets the next bytes go. */
interface Link {
  freeAt: number;
}

function check(ok: boolean, message: string): void {
  if (!ok) throw new Error(`delay: ${message}`);
}

function checked(settings: DelaySettings): DelaySettings {
  const { delayMsPerDirection: ms, bytesPerSecondPerDirection: rate } = settings;
  check(ms >= 0 && ms <= MAX_DELAY_MS, `delayMsPerDirection must be 0 to ${MAX_DELAY_MS}`);
  check(rate === null || (Number.isFinite(rate) && rate >= 1), "bytesPerSecondPerDirection must be at least 1, or null");
  return settings;
}

/** Carries source to sink, late and in order. Returns the function that drops what is still waiting. */
function carry(source: Socket, sink: Socket, link: Link, shared: Shared, handshakeFrom: number | null): () => void {
  const queue: Array<{ due: number; data: Buffer | null }> = []; // null: the source has ended
  let queuedBytes = 0;
  let timer: NodeJS.Timeout | undefined;
  let draining = false;
  let stopped = false;

  const pump = (): void => {
    if (timer || draining || stopped) return;
    for (let head = queue[0]; head; head = queue[0]) {
      const now = performance.now();
      const at = Math.max(head.due, shared.holdUntil, head.data ? link.freeAt : 0);
      if (at > now) {
        timer = setTimeout(() => {
          timer = undefined;
          pump();
        }, Math.ceil(at - now));
        return;
      }
      if (!head.data) {
        queue.shift();
        sink.end();
        return;
      }
      const rate = shared.settings.bytesPerSecondPerDirection;
      const slice = rate === null ? head.data.length : Math.max(1, Math.floor(rate / SLICES_PER_SECOND));
      const part = head.data.subarray(0, slice);
      if (part.length === head.data.length) queue.shift();
      else head.data = head.data.subarray(part.length);
      queuedBytes -= part.length;
      if (rate !== null) link.freeAt = Math.max(link.freeAt, now) + (part.length / rate) * 1000;
      const more = sink.write(part);
      if (queuedBytes < shared.maxBufferedBytes) source.resume();
      if (!more) {
        draining = true;
        sink.once("drain", () => {
          draining = false;
          pump();
        });
        return;
      }
    }
  };

  const enqueue = (data: Buffer | null): void => {
    const { delayMsPerDirection: ms, handshakeDelay } = shared.settings;
    const now = performance.now();
    // A real sender could not have sent before the handshake's round trip was over.
    const sentAt = handshakeFrom !== null && handshakeDelay ? Math.max(now, handshakeFrom + 2 * ms) : now;
    queue.push({ due: sentAt + ms, data });
    queuedBytes += data?.length ?? 0;
    if (queuedBytes >= shared.maxBufferedBytes) source.pause();
    pump();
  };
  source.on("data", enqueue).on("end", () => enqueue(null));

  return () => {
    stopped = true;
    clearTimeout(timer);
    queue.length = 0;
  };
}

/** Joins an accepted connection to the target. Returns the function that tears both down at once. */
function join(near: Socket, targetPort: number, links: [Link, Link], shared: Shared, gone: () => void): () => void {
  const acceptedAt = performance.now();
  const far = connect({ host: LOOPBACK, port: targetPort, allowHalfOpen: true });
  const stops = [
    carry(near, far, links[0], shared, acceptedAt),
    carry(far, near, links[1], shared, null),
  ];
  let open = 2;
  const drop = (reset = false): void => {
    for (const stop of stops) stop();
    for (const socket of [near, far]) {
      if (reset && !socket.connecting && !socket.destroyed) socket.resetAndDestroy();
      else socket.destroy();
    }
  };
  for (const socket of [near, far]) {
    // A reset or a refused target reaches the other end as a reset, at once: what still waited is lost.
    socket.on("error", () => drop(true)).on("close", () => {
      // One clean close may still leave bytes on their way to the other end; two leave nothing to do.
      if (--open > 0) return;
      drop();
      gone();
    });
  }
  return drop;
}

export async function startDelay(options: DelayOptions): Promise<Delay> {
  const { listenPort, targetPort, listenHost = LOOPBACK, targetHost = LOOPBACK } = options;
  check(listenHost === LOOPBACK && targetHost === LOOPBACK, `both addresses must be ${LOOPBACK}`);
  // net.connect throws on a bad port, which here would be inside a connection handler: refuse it now.
  check(Number.isInteger(targetPort) && targetPort > 0 && targetPort <= 65_535, "targetPort must be 1 to 65535");
  check(listenPort === 0 || listenPort !== targetPort, "listenPort and targetPort must differ");
  const maxBufferedBytes = options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
  check(maxBufferedBytes >= 1, "maxBufferedBytes must be at least 1");
  const shared: Shared = {
    settings: checked({
      delayMsPerDirection: options.delayMsPerDirection ?? 0,
      bytesPerSecondPerDirection: options.bytesPerSecondPerDirection ?? null,
      handshakeDelay: options.handshakeDelay ?? true,
    }),
    holdUntil: 0,
    held: false,
    maxBufferedBytes,
  };
  const links: [Link, Link] = [{ freeAt: 0 }, { freeAt: 0 }];
  const connections = new Set<() => void>();
  const server = createServer({ allowHalfOpen: true }, (near) => {
    const drop = join(near, targetPort, links, shared, () => connections.delete(drop));
    connections.add(drop);
  });
  await once(server.listen(listenPort, LOOPBACK), "listening");
  server.on("error", () => process.stderr.write("delay: could not accept a connection\n"));

  let closing: Promise<void> | undefined;
  return {
    port: (server.address() as AddressInfo).port,
    set: (next) => {
      shared.settings = checked({ ...shared.settings, ...next });
    },
    hold: (seconds) => {
      check(seconds > 0 && seconds <= MAX_HOLD_SECONDS, `hold needs 0 to ${MAX_HOLD_SECONDS} seconds`);
      check(!shared.held, "hold can be switched on only once");
      shared.held = true;
      shared.holdUntil = performance.now() + seconds * 1000;
    },
    close: () =>
      (closing ??= new Promise((resolve) => {
        server.close(() => resolve());
        for (const drop of connections) drop();
      })),
  };
}
