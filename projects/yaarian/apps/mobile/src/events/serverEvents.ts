import { EventId, ServerEvent, ServerEventV2, SIGNALING_PROTOCOL_VERSION, SIGNALING_PROTOCOL_VERSION_V2, UtcTimestamp } from "@yaarian/shared";
import { z } from "zod";

import { ReadableFriendRequest } from "../api/endpoints";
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
  // Tolerate unknown introPromptId on friend.request.received / .updated while validating every other field strictly (F-T-055-31).
  if (raw !== null && typeof raw === "object") {
    const obj = raw as { v?: unknown; type?: unknown };
    if (obj.v === expectedVersion && (obj.type === "friend.request.received" || obj.type === "friend.request.updated")) {
      const tolerant = z.strictObject({
        v: z.literal(expectedVersion),
        eventId: EventId,
        type: z.literal(obj.type),
        occurredAt: UtcTimestamp,
        request: ReadableFriendRequest,
      });
      const hit = parseServerData(tolerant, raw);
      if (hit.ok) return { kind: "event", event: hit.data as E };
    }
  }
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
