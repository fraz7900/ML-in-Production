/**
 * A slow link for the phone tests (D-324): TCP forwarding from 127.0.0.1 to 127.0.0.1 with a delay,
 * a rate limit and holds. One instance is one phone's radio link, over all its ports. The bytes carry
 * sign-in keys and room tokens, so nothing of them is written anywhere.
 *
 * Above 1 MiB on its way in one direction of a connection the sender is paused, and such a body takes
 * longer than one delay (5 MB at 150 ms: about 760 ms). A call's messages are far smaller.
 */
import { once } from "node:events";
import { connect, createServer, type AddressInfo, type Server, type Socket } from "node:net";

const LOOPBACK = "127.0.0.1";
const DEFAULT_MAX_BUFFERED_BYTES = 1024 * 1024; // for each direction of each connection
const PIECES_PER_SECOND = 20;
const MAX_DELAY_MS = 60_000;
const MAX_HOLD_SECONDS = 600;

export interface DelaySettings {
  /** One way. A round trip costs twice this; see fromRoundTrip. */
  delayMsPerDirection: number;
  /** Shared by all ports and connections, counted apart for each direction. null means no limit. */
  bytesPerSecondPerDirection: number | null;
  /** The first bytes to the target wait one round trip more, as after a real TCP handshake. */
  handshakeDelay: boolean;
}

export interface PortPair {
  listenPort: number;
  targetPort: number;
}

export interface DelayOptions extends Partial<DelaySettings> {
  ports: PortPair[];
  listenHost?: string;
  targetHost?: string;
  maxBufferedBytes?: number;
}

export interface Delay {
  /** The listening ports, in the order of the pairs given. */
  ports: number[];
  set(next: Partial<DelaySettings>): void;
  hold(seconds: number): void;
  close(): Promise<void>;
}

export function fromRoundTrip(ms: number): Pick<DelaySettings, "delayMsPerDirection"> {
  return { delayMsPerDirection: ms / 2 };
}

/** The time on the rate limit that one piece has booked. */
interface Turn {
  readonly bytes: number;
  endsAt: number;
  /** Sets its piece's timer anew: a booking can move earlier than the timer that waits for it. */
  wake(): void;
}

/** One direction of the link: until when the rate limit is taken, and by whom, in booking order. */
interface Link {
  freeAt: number;
  readonly booked: Set<Turn>;
}

interface Shared {
  settings: DelaySettings;
  holdUntil: number;
  /** The delay that holds when the link comes back, for everything that had not arrived before. */
  holdDelayMs: number;
  readonly maxBufferedBytes: number;
  readonly links: [up: Link, down: Link];
}

interface Connection {
  /** When the handshake is over. Until then nothing sets out to the target. */
  establishedAt: number;
  drop(): void;
}

function check(ok: boolean, message: string): void {
  if (!ok) throw new Error(`delay: ${message}`);
}

const wholeNumber = (value: number, min: number): boolean =>
  Number.isInteger(value) && value >= min && value <= 65_535;

function checked(settings: DelaySettings): DelaySettings {
  const { delayMsPerDirection: ms, bytesPerSecondPerDirection: rate, handshakeDelay } = settings;
  check(Number.isFinite(ms) && ms >= 0 && ms <= MAX_DELAY_MS, `delayMsPerDirection must be 0 to ${MAX_DELAY_MS}`);
  check(rate === null || (Number.isFinite(rate) && rate >= 1), "bytesPerSecondPerDirection must be at least 1, or null");
  check(typeof handshakeDelay === "boolean", "handshakeDelay must be true or false");
  return settings;
}

/**
 * A dead link carried nothing: what was booked and has not arrived is booked again, from the hold's end,
 * at the rate and delay that hold now.
 */
function rebook(link: Link, shared: Shared): void {
  const rate = shared.settings.bytesPerSecondPerDirection;
  link.freeAt = shared.holdUntil + shared.holdDelayMs;
  for (const turn of link.booked) {
    link.freeAt += rate === null ? 0 : (turn.bytes / rate) * 1000;
    turn.endsAt = link.freeAt;
    turn.wake();
  }
}

/**
 * Carries source to sink, late and in order. A hold is a dead link: whatever had not arrived when it
 * began, or is sent during it, sets out when it ends and takes its full delay from then.
 * Returns the function that drops what is still waiting.
 */
function carry(source: Socket, sink: Socket, link: Link, shared: Shared, notBefore: () => number): () => void {
  const queue: Array<{ sentAt: number; delayMs: number; data: Buffer | null }> = []; // null: the source has ended
  let queuedBytes = 0;
  let turn: Turn | undefined; // for the next piece
  let timer: NodeJS.Timeout | undefined;
  let draining = false;
  let stopped = false;

  const release = (): void => {
    const booked = turn !== undefined && link.booked.delete(turn);
    turn = undefined;
    // Cut off during a hold: its time goes back to the others.
    if (booked && performance.now() < shared.holdUntil) rebook(link, shared);
  };

  const wait = (ms: number): void => {
    timer = setTimeout(() => {
      timer = undefined;
      pump();
    }, Math.ceil(ms));
  };

  const wake = (): void => {
    clearTimeout(timer);
    timer = undefined;
    pump();
  };

  const pump = (): void => {
    if (timer || draining || stopped) return;
    for (let head = queue[0]; head; head = queue[0]) {
      const now = performance.now();
      const delayMs = head.sentAt < shared.holdUntil ? shared.holdDelayMs : head.delayMs;
      const due = Math.max(head.sentAt, shared.holdUntil, notBefore()) + delayMs;
      if (due > now) return wait(due - now);
      if (!head.data) {
        queue.shift();
        sink.end();
        return;
      }
      const rate = shared.settings.bytesPerSecondPerDirection;
      let size = head.data.length;
      if (rate !== null) {
        // Turns are booked in the order of asking, one small piece at a time, so connections alternate.
        if (!turn) {
          const bytes = Math.min(size, Math.max(1, Math.floor(rate / PIECES_PER_SECOND)));
          link.freeAt = Math.max(link.freeAt, now) + (bytes / rate) * 1000;
          turn = { bytes, endsAt: link.freeAt, wake };
          link.booked.add(turn);
        }
        // A piece arrives when its last byte would: never sooner than its size allows.
        if (turn.endsAt > now) return wait(turn.endsAt - now);
        size = turn.bytes;
      }
      release();
      const part = head.data.subarray(0, size);
      if (part.length === head.data.length) queue.shift();
      else head.data = head.data.subarray(part.length);
      queuedBytes -= part.length;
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
    queue.push({ sentAt: performance.now(), delayMs: shared.settings.delayMsPerDirection, data });
    queuedBytes += data?.length ?? 0;
    if (queuedBytes >= shared.maxBufferedBytes) source.pause();
    pump();
  };
  source.on("data", enqueue).on("end", () => enqueue(null));

  return () => {
    stopped = true;
    clearTimeout(timer);
    release();
    queue.length = 0;
  };
}

/** Joins an accepted connection to the target. */
function join(near: Socket, targetPort: number, shared: Shared, gone: (connection: Connection) => void): Connection {
  const far = connect({ host: LOOPBACK, port: targetPort, allowHalfOpen: true });
  // Without this a second small write waits about 40 ms for the first to be acknowledged.
  near.setNoDelay(true);
  far.setNoDelay(true);
  const { handshakeDelay, delayMsPerDirection } = shared.settings;
  const handshakeMs = handshakeDelay ? 2 * delayMsPerDirection : 0;
  const connection: Connection = {
    establishedAt: Math.max(performance.now(), shared.holdUntil) + handshakeMs,
    drop: () => drop(),
  };
  const stops = [
    carry(near, far, shared.links[0], shared, () => connection.establishedAt),
    carry(far, near, shared.links[1], shared, () => 0),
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
      gone(connection);
    });
  }
  return connection;
}

export async function startDelay(options: DelayOptions): Promise<Delay> {
  const { ports, listenHost = LOOPBACK, targetHost = LOOPBACK } = options;
  check(listenHost === LOOPBACK && targetHost === LOOPBACK, `both addresses must be ${LOOPBACK}`);
  check(Array.isArray(ports) && ports.length > 0, "ports must be a list of port pairs");
  // Read once: the listeners open one after the other, and the caller's objects may change meanwhile.
  const pairs = ports.map(({ listenPort, targetPort }) => ({ listenPort, targetPort }));
  for (const { listenPort, targetPort } of pairs) {
    // Node would read an object here as a whole address, and a bad target would throw inside a handler.
    check(wholeNumber(listenPort, 0), "listenPort must be 0 to 65535");
    check(wholeNumber(targetPort, 1), "targetPort must be 1 to 65535");
    check(!pairs.some((other) => listenPort === other.targetPort), "listenPort and targetPort must differ");
  }
  const maxBufferedBytes = options.maxBufferedBytes ?? DEFAULT_MAX_BUFFERED_BYTES;
  check(Number.isFinite(maxBufferedBytes) && maxBufferedBytes >= 1, "maxBufferedBytes must be at least 1");
  const shared: Shared = {
    settings: checked({
      delayMsPerDirection: options.delayMsPerDirection ?? 0,
      bytesPerSecondPerDirection: options.bytesPerSecondPerDirection ?? null,
      handshakeDelay: options.handshakeDelay ?? true,
    }),
    holdUntil: 0,
    holdDelayMs: 0,
    maxBufferedBytes,
    links: [{ freeAt: 0, booked: new Set() }, { freeAt: 0, booked: new Set() }],
  };

  const connections = new Set<Connection>();
  const servers: Server[] = [];
  let closing: Promise<unknown> | undefined;
  const close = async (): Promise<void> => {
    closing ??= Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
    for (const connection of connections) connection.drop();
    await closing;
  };
  try {
    for (const { listenPort, targetPort } of pairs) {
      const server = createServer({ allowHalfOpen: true }, (near) => {
        connections.add(join(near, targetPort, shared, (connection) => connections.delete(connection)));
      });
      await once(server.listen(listenPort, LOOPBACK), "listening");
      server.on("error", () => process.stderr.write("delay: could not accept a connection\n"));
      servers.push(server);
    }
  } catch (error) {
    await close();
    throw error;
  }

  // At a hold, and again when the settings change while it lasts.
  const interrupted = (now: number): void => {
    const { delayMsPerDirection, handshakeDelay } = shared.settings;
    shared.holdDelayMs = delayMsPerDirection;
    for (const link of shared.links) rebook(link, shared);
    // A handshake that was not over starts again when the link is back.
    for (const connection of connections) {
      if (connection.establishedAt > now) {
        connection.establishedAt = shared.holdUntil + (handshakeDelay ? 2 * delayMsPerDirection : 0);
      }
    }
  };

  return {
    ports: servers.map((server) => (server.address() as AddressInfo).port),
    set: (next) => {
      shared.settings = checked({ ...shared.settings, ...next });
      const now = performance.now();
      if (now < shared.holdUntil) { shared.holdDelayMs = shared.settings.delayMsPerDirection; for (const link of shared.links) rebook(link, shared); }
    },
    hold: (seconds) => {
      check(Number.isFinite(seconds) && seconds > 0 && seconds <= MAX_HOLD_SECONDS, `seconds must be above 0, to ${MAX_HOLD_SECONDS}`);
      const now = performance.now();
      check(now >= shared.holdUntil, "a hold is already running");
      shared.holdUntil = now + seconds * 1000;
      interrupted(now);
    },
    close,
  };
}
