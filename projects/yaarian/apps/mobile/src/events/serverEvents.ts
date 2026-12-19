import { ServerEvent, SIGNALING_PROTOCOL_VERSION } from "@yaarian/shared";

export type ParsedFrame =
  | { kind: "event"; event: ServerEvent }
  /** The server speaks another protocol version: the app must be updated, not retried. */
  | { kind: "update_required" }
  | { kind: "ignored" };

/** Parses one WebSocket text frame with the shared schema. Anything invalid is ignored (never logged). */
export function parseServerFrame(data: unknown): ParsedFrame {
  if (typeof data !== "string") return { kind: "ignored" };
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return { kind: "ignored" };
  }
  const parsed = ServerEvent.safeParse(raw);
  if (parsed.success) return { kind: "event", event: parsed.data };
  const version = (raw as { v?: unknown } | null)?.v;
  return typeof version === "number" && version !== SIGNALING_PROTOCOL_VERSION
    ? { kind: "update_required" }
    : { kind: "ignored" };
}

/** `https://host` -> `wss://host/v1/events` (and `http` -> `ws`). The token is NEVER put in the URL. */
export function eventsUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/^http/, "ws").replace(/\/$/, "")}${path}`;
}
