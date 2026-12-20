import Fastify, { LogController, type FastifyInstance, type FastifyReply, type FastifyRequest, type RawServerDefault } from "fastify";
import { WebhookReceiver, type WebhookEvent } from "livekit-server-sdk";
import type { Pool } from "pg";

import type { Config } from "../config.js";
import { transact } from "../db.js";
import { createLogging } from "../logging.js";

// T-019.1c (join-check design section 1): the internal LiveKit webhook intake. It verifies the signature over the
// raw body and stores the event in the inbox, keyed by event id. A separate Fastify instance, never part of the
// public app; nothing binds it yet and nothing acts on the inbox (the decision is T-019.1d).

export const WEBHOOK_PATH = "/internal/livekit";
export const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;
const MEDIA_TYPE = "application/webhook+json";
const JWT_CLOCK_TOLERANCE_SECONDS = 5;
const STALE_PAST_SECONDS = 300;
const STALE_FUTURE_SECONDS = 5;
const MAX_EVENT_ID_BYTES = 128;
const MAX_TARGET_BYTES = 256;
const INBOX_STATEMENT_TIMEOUT_MS = 2_000;

interface InboxItem {
  id: string;
  kind: "participant_joined" | "room_started";
  createdAt: number;
  roomName: string;
  roomSid: string;
  identity: string | null;
  participantSid: string | null;
}

// Exactly one nonempty Authorization header. Node drops duplicates in `headers`, so count the raw header lines.
function singleAuthorization(rawHeaders: readonly string[]): string | undefined {
  const values = rawHeaders.filter((_, index) => index % 2 === 1 && rawHeaders[index - 1]?.toLowerCase() === "authorization");
  return values.length === 1 && values[0] ? values[0] : undefined;
}

// The decoded string must round-trip byte for byte: no invalid UTF-8, and a BOM is kept, not stripped.
function decodeExact(raw: Buffer): string | undefined {
  try {
    const text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);
    return Buffer.from(text, "utf8").equals(raw) ? text : undefined;
  } catch {
    return undefined;
  }
}

function target(value: string | undefined): string | undefined {
  return value && Buffer.byteLength(value) <= MAX_TARGET_BYTES ? value : undefined;
}

// Project only the fields we use. `undefined` is a malformed event; `null` is a verified event type we ignore.
function project(event: WebhookEvent): InboxItem | null | undefined {
  const createdAt = Number(event.createdAt);
  if (!event.id || Buffer.byteLength(event.id) > MAX_EVENT_ID_BYTES || !event.event
    || !Number.isSafeInteger(createdAt) || createdAt <= 0) return undefined;
  if (event.event !== "participant_joined" && event.event !== "room_started") return null;
  const roomName = target(event.room?.name);
  const roomSid = target(event.room?.sid);
  if (!roomName || !roomSid) return undefined;
  const base = { id: event.id, kind: event.event, createdAt, roomName, roomSid };
  if (event.event === "room_started") return { ...base, identity: null, participantSid: null };
  const identity = target(event.participant?.identity);
  const participantSid = target(event.participant?.sid);
  return identity && participantSid ? { ...base, identity, participantSid } : undefined;
}

export function buildWebhookApp(options: { pool: Pool; config: Config; log?: (line: string) => void }): FastifyInstance {
  const { pool, config } = options;
  const logging = createLogging(options.log ?? (() => undefined));
  const receiver = new WebhookReceiver(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const app = Fastify<RawServerDefault>({
    loggerInstance: logging.logger,
    logController: new LogController({ disableRequestLogging: true }),
    exposeHeadRoutes: false,
    bodyLimit: MAX_WEBHOOK_BODY_BYTES,
  });
  // Empty bodies only: no request, header, token or exception dump reaches a response or a log line.
  const respond = (reply: FastifyReply, status: number) => reply.code(status).send();
  app.addHook("onRoute", (route) => { logging.routes.add(route.url); });
  app.addHook("onResponse", async (request: FastifyRequest, reply) => {
    logging.request({ method: request.method, route: request.is404 ? "unknown" : request.routeOptions.url ?? "unknown",
      status: reply.statusCode, duration: reply.elapsedTime });
  });
  app.setNotFoundHandler((_request, reply) => respond(reply, 404));
  app.setErrorHandler((error: unknown, _request, reply) => {
    const status = (error as { statusCode?: unknown } | null)?.statusCode;
    return respond(reply, status === 413 || status === 415 ? status : 400);
  });
  // Only the signed media type is parsed, as a raw buffer: the signature covers the exact bytes.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser(MEDIA_TYPE, { parseAs: "buffer", bodyLimit: MAX_WEBHOOK_BODY_BYTES }, (_request, body, done) => done(null, body));
  app.addHook("onRequest", async (request, reply) => {
    const [essence, ...params] = (request.headers["content-type"] ?? "").split(";").map((part) => part.trim().toLowerCase());
    const charsetOk = params.every((param) => param === "charset=utf-8");
    if (request.method === "POST" && (essence !== MEDIA_TYPE || !charsetOk || request.headers["content-encoding"] !== undefined)) {
      return respond(reply, 415);
    }
    return undefined;
  });

  app.post(WEBHOOK_PATH, async (request, reply) => {
    const raw = request.body as Buffer;
    const authorization = singleAuthorization(request.raw.rawHeaders);
    if (!authorization) return respond(reply, 401);
    const text = decodeExact(raw);
    if (text === undefined) return respond(reply, 400);
    let event: WebhookEvent;
    try {
      event = await receiver.receive(text, authorization, false, JWT_CLOCK_TOLERANCE_SECONDS);
    } catch {
      return respond(reply, 401);
    }
    const item = project(event);
    if (item === undefined) {
      logging.warnWebhook("livekit_event_malformed");
      return respond(reply, 400);
    }
    if (item === null) return respond(reply, 204);
    // A stale verified event is still processed: the decision is a fresh check at processing time.
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (item.createdAt < nowSeconds - STALE_PAST_SECONDS || item.createdAt > nowSeconds + STALE_FUTURE_SECONDS) {
      logging.warnWebhook("livekit_event_stale");
    }
    try {
      await transact(pool, async (db) => {
        await db.query(`SET LOCAL statement_timeout = ${INBOX_STATEMENT_TIMEOUT_MS}`);
        await db.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
          VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (event_id) DO NOTHING`,
        [item.id, item.kind, item.createdAt, item.roomName, item.roomSid, item.identity, item.participantSid]);
      });
    } catch {
      // T-019.1d adds the fail-closed removal here; until then a DB error only reports.
      logging.warnWebhook("livekit_inbox_unavailable");
      return respond(reply, 503);
    }
    return respond(reply, 204);
  });

  return app;
}
