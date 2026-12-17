import { SessionToken } from "@yaarian/shared";

import { parseServerFrame } from "./serverEvents";
import type { ServerEvent } from "@yaarian/shared";

export type SocketStatus = "connecting" | "open" | "closed" | "update_required";

interface SocketLike {
  onopen: (() => void) | null;
  onmessage: ((message: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  close(): void;
}
export type SocketFactory = (url: string, protocols: string[]) => SocketLike;

export interface EventSocketOptions {
  url: string;
  token: string;
  onEvent: (event: ServerEvent) => void;
  onStatus: (status: SocketStatus) => void;
  createSocket?: SocketFactory;
}

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;

/**
 * Authenticated event stream (`GET /v1/events`). The session token travels in the
 * `Sec-WebSocket-Protocol` header (the second WebSocket constructor argument), never in the URL.
 * Reconnects with exponential backoff; stops for good on a protocol version mismatch.
 */
export function connectEvents(options: EventSocketOptions): () => void {
  const create: SocketFactory = options.createSocket ?? ((url, protocols) => new WebSocket(url, protocols) as SocketLike);
  const token = SessionToken.parse(options.token);
  let stopped = false;
  let backoff = INITIAL_BACKOFF_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let socket: SocketLike | null = null;

  const open = () => {
    options.onStatus("connecting");
    const current = create(options.url, [token]);
    socket = current;
    current.onopen = () => {
      backoff = INITIAL_BACKOFF_MS;
      options.onStatus("open");
    };
    current.onmessage = ({ data }) => {
      const frame = parseServerFrame(data);
      if (frame.kind === "event") options.onEvent(frame.event);
      if (frame.kind === "update_required") {
        stopped = true;
        options.onStatus("update_required");
        current.close();
      }
    };
    current.onclose = () => {
      if (stopped) return;
      options.onStatus("closed");
      timer = setTimeout(open, backoff);
      backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
    };
    current.onerror = () => current.close();
  };

  open();
  return () => {
    stopped = true;
    if (timer !== null) clearTimeout(timer);
    socket?.close();
  };
}
