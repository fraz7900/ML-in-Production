import { SessionToken } from "@yaarian/shared";

import { chance } from "../chance";
import { parseServerFrame, parseServerFrameV2, type ParsedFrame } from "./serverEvents";
import type { ServerEvent, ServerEventV2 } from "@yaarian/shared";

export type SocketStatus = "connecting" | "open" | "closed" | "update_required";

interface SocketLike {
  /** The subprotocol the server selected; must be `EVENTS_SUBPROTOCOL`. */
  protocol?: string;
  onopen: (() => void) | null;
  onmessage: ((message: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  close(): void;
}
export type SocketFactory = (url: string, protocols: string[]) => SocketLike;

export interface EventSocketOptions<E = ServerEvent> {
  url: string;
  token: string;
  onEvent: (event: E) => void;
  onStatus: (status: SocketStatus) => void;
  /** The connection that is open has stood for a while. */
  onStood?: () => void;
  /** Subscribes to foreground returns: resets the wait and pulls a longer pending retry forward. Returns an unsubscribe. */
  onForeground?: (listener: () => void) => () => void;
  createSocket?: SocketFactory;
  /** Source of chance in [0, 1) for the waits between connections. */
  chance?: () => number;
}

/** T-009 API alignment: the client offers `[subprotocol, sessionToken]` and the server selects the first. */
export const EVENTS_SUBPROTOCOL = "yaarian.v1";
/** The explicit opt-in to consent offers (T-028, D-106). Used by `connectEventsV2` only; v1 stays the default. */
export const EVENTS_SUBPROTOCOL_V2 = "yaarian.v2";

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;
/** Up to this share of a wait is taken off by chance, so that phones do not all reconnect at once (F-T-048-442). */
const BACKOFF_SPREAD_SHARE = 0.5;
/**
 * The first wait after a connection also gets up to this much more, so that the phones that a restarting server lets go
 * at once do not come back in one second (F-T-052-290).
 */
const RECONNECT_SCATTER_MS = 5_000;
/**
 * A connection has stood when it was open this long. One that is accepted and closed sooner counts as refused: the wait
 * keeps growing (F-T-048-509).
 */
const STOOD_AFTER_MS = 10_000;

/**
 * Authenticated event stream (`GET /v1/events`). The session token travels in the
 * `Sec-WebSocket-Protocol` header (the second WebSocket constructor argument), never in the URL. The client
 * offers `["yaarian.v1", token]` and only trusts a connection whose selected subprotocol is `yaarian.v1`.
 * Reconnects with exponential backoff; stops for good on a protocol version mismatch.
 */
export function connectEvents(options: EventSocketOptions): () => void {
  return connect(options, EVENTS_SUBPROTOCOL, parseServerFrame);
}

/** As `connectEvents`, but every connection and reconnect requires `yaarian.v2` and frames are `ServerEventV2`. */
export function connectEventsV2(options: EventSocketOptions<ServerEventV2>): () => void {
  return connect(options, EVENTS_SUBPROTOCOL_V2, parseServerFrameV2);
}

function connect<E>(options: EventSocketOptions<E>, subprotocol: string, parse: (data: unknown) => ParsedFrame<E>): () => void {
  const create: SocketFactory = options.createSocket ?? ((url, protocols) => new WebSocket(url, protocols) as SocketLike);
  const token = SessionToken.parse(options.token);
  let stopped = false;
  let backoff = INITIAL_BACKOFF_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let timerDueAt: number | null = null;
  let lastAttemptAt = 0;
  let inFlight = false;
  let socket: SocketLike | null = null;
  let standing: ReturnType<typeof setTimeout> | undefined;

  const firstWait = () => {
    const draw = options.chance ?? chance;
    return INITIAL_BACKOFF_MS - Math.floor(draw() * INITIAL_BACKOFF_MS * BACKOFF_SPREAD_SHARE) + Math.floor(draw() * RECONNECT_SCATTER_MS);
  };

  const elapsed = () => performance.now();

  const scheduleOpen = (delayMs: number) => {
    timerDueAt = elapsed() + delayMs;
    timer = setTimeout(() => {
      timer = null;
      timerDueAt = null;
      open();
    }, delayMs);
  };

  const open = () => {
    inFlight = true;
    let wasAccepted = false;
    lastAttemptAt = elapsed();
    options.onStatus("connecting");
    const current = create(options.url, [subprotocol, token]);
    socket = current;
    current.onopen = () => {
      if (stopped) return;
      if (current.protocol !== subprotocol) {
        // The server did not pick our subprotocol (wrong endpoint or a token-echoing server): do not use it.
        current.close();
        return;
      }
      wasAccepted = true;
      standing = setTimeout(() => {
        backoff = INITIAL_BACKOFF_MS;
        options.onStood?.();
      }, STOOD_AFTER_MS);
      options.onStatus("open");
    };
    current.onmessage = ({ data }) => {
      // A stopped socket that still has frames on the way says nothing any more (F-T-048-486).
      if (stopped || current.protocol !== subprotocol) return;
      const frame = parse(data);
      if (frame.kind === "event") options.onEvent(frame.event);
      if (frame.kind === "update_required") {
        stopped = true;
        inFlight = false;
        clearTimeout(standing);
        options.onStatus("update_required");
        current.close();
      }
    };
    current.onclose = () => {
      inFlight = false;
      clearTimeout(standing);
      if (stopped) return;
      // Wait floor after a loss counts from the loss of an accepted connection, never its old start (F-T-048-617).
      if (wasAccepted) lastAttemptAt = elapsed();
      options.onStatus("closed");
      const draw = options.chance ?? chance;
      // Extra wait by chance up to the third wait (1, 2, 4 s) so a second restart is not followed by a rush (F-T-048-538).
      const scatter = backoff <= 4 * INITIAL_BACKOFF_MS ? Math.floor(draw() * RECONNECT_SCATTER_MS) : 0;
      scheduleOpen(backoff - Math.floor(draw() * backoff * BACKOFF_SPREAD_SHARE) + scatter);
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
    };
    current.onerror = () => current.close();
  };

  const stopForeground = options.onForeground?.(() => {
    if (stopped) return;
    backoff = INITIAL_BACKOFF_MS;
    if (inFlight || timer === null || timerDueAt === null) return;
    const targetAt = Math.max(elapsed(), lastAttemptAt + firstWait());
    if (targetAt >= timerDueAt) return;
    clearTimeout(timer);
    scheduleOpen(Math.max(0, targetAt - elapsed()));
  });

  open();
  return () => {
    stopped = true;
    stopForeground?.();
    clearTimeout(standing);
    if (timer !== null) clearTimeout(timer);
    timer = null;
    timerDueAt = null;
    socket?.close();
  };
}
