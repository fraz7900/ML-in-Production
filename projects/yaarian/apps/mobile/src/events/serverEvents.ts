import { ServerEvent, ServerEventV2, SIGNALING_PROTOCOL_VERSION, SIGNALING_PROTOCOL_VERSION_V2 } from "@yaarian/shared";
import type { z } from "zod";

import { MAX_FRAME_CHARS, parseJsonText, parseServerData } from "../serverData";

export type ParsedFrame<E = ServerEvent> =
  | { kind: "event"; event: E }
  /** The server speaks another protocol version: the app must be updated, not retried. */
  | { kind: "update_required" }
  | { kind: "ignored" };

function parseFrame<E>(schema: z.ZodType<E>, expectedVersion: number, data: unknown): ParsedFrame<E> {
  if (typeof data !== "string") return { kind: "ignored" };
  const raw = parseJsonText(data, MAX_FRAME_CHARS);
  if (raw === undefined) return { kind: "ignored" };
  const parsed = parseServerData(schema, raw);
  if (parsed.ok) return { kind: "event", event: parsed.data };
  const version = (raw as { v?: unknown } | null)?.v;
  return typeof version === "number" && version !== expectedVersion ? { kind: "update_required" } : { kind: "ignored" };
}

/** Parses one WebSocket text frame with the shared v1 schema, unknown keys dropped. Anything invalid is ignored (never logged). */
export const parseServerFrame = (data: unknown): ParsedFrame => parseFrame(ServerEvent, SIGNALING_PROTOCOL_VERSION, data);

/** The v2 entry point: consent frames carry the recipient's offer. A v1 frame is never accepted (no silent downgrade). */
export const parseServerFrameV2 = (data: unknown): ParsedFrame<ServerEventV2> =>
  parseFrame(ServerEventV2, SIGNALING_PROTOCOL_VERSION_V2, data);

/** `https://host` -> `wss://host/v1/events` (and `http` -> `ws`). The token is NEVER put in the URL. */
export function eventsUrl(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/^http/, "ws").replace(/\/$/, "")}${path}`;
}
