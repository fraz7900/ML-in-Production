import { createHash } from "node:crypto";

import Fastify, { LogController, type FastifyInstance, type FastifyReply, type RawServerDefault } from "fastify";
import { TokenVerifier, WebhookReceiver, type WebhookEvent } from "livekit-server-sdk";
import type { Pool } from "pg";

import type { Config } from "../config.js";
import { transact } from "../db.js";
import { createLogging } from "../logging.js";
import { closeAttendance } from "./attendance.js";
import { requireTestControls, type FailClosedItem, type joinChecker, type JoinOutcome } from "./join-check.js";
import { joinClock, waitForPhase } from "./join-phases.js";

// T-019.1c (join-check design section 1): the internal LiveKit webhook intake. It verifies the signature over the
// raw body and stores the event in the inbox, keyed by event id. A separate Fastify instance, never part of the
// public app; nothing binds it yet and nothing acts on the inbox (the decision is T-019.1d).

export const WEBHOOK_PATH = "/internal/livekit";
export const MAX_WEBHOOK_BODY_BYTES = 64 * 1024;
const MEDIA_TYPE = "application/webhook+json";
const JWT_CLOCK_TOLERANCE_SECONDS = 5;
const STALE_PAST_SECONDS = 300n;
const STALE_FUTURE_SECONDS = 5n;
const MAX_EVENT_ID_BYTES = 128;
const MAX_TARGET_BYTES = 256;
const INBOX_STATEMENT_TIMEOUT_MS = 2_000;

interface InboxItem {
  id: string;
  kind: "participant_joined" | "room_started";
  createdAt: bigint;
  roomName: string;
  roomSid: string;
  identity: string | null;
  participantSid: string | null;
}

// Node drops duplicate headers in `headers`, so count the raw header lines.
function rawHeaderValues(rawHeaders: readonly string[], name: string): string[] {
  return rawHeaders.filter((_, index) => index % 2 === 1 && rawHeaders[index - 1]?.toLowerCase() === name);
}

// Exactly one nonempty Authorization header.
function singleAuthorization(rawHeaders: readonly string[]): string | undefined {
  const values = rawHeaderValues(rawHeaders, "authorization");
  return values.length === 1 && values[0] ? values[0] : undefined;
}

// Exactly one Content-Type line: the signed media type, with no parameter other than charset=utf-8 (quoted or not).
function isSignedMediaType(rawHeaders: readonly string[]): boolean {
  const values = rawHeaderValues(rawHeaders, "content-type");
  if (values.length !== 1) return false;
  const [essence, ...params] = (values[0] ?? "").split(";").map((part) => part.trim().toLowerCase());
  return essence === MEDIA_TYPE && params.every((param) => param.replace(/^charset="?([^"]*)"?$/, "charset=$1") === "charset=utf-8");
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
// createdAt is int64 seconds: any nonzero value is kept as a bigint (an unset field decodes as zero) and the stale
// window only counts it (F-T-019-1012).
function project(event: WebhookEvent): InboxItem | null | undefined {
  const createdAt = event.createdAt;
  if (!event.id || Buffer.byteLength(event.id) > MAX_EVENT_ID_BYTES || !event.event || createdAt === 0n) return undefined;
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


// `check` decides a stored event and `failClosed` removes its participant when no decision could be made (T-019.1d);
// without them the intake only stores. Production wiring passes `createRemovalRetries`, whose retention set (R10) owns
// failed upserts. `joinChecker().failClosed` alone raises the alert instead (F-T-019-1523); a hand-written `failClosed`
// owns that duty itself. `controls` are test-only hooks passed in by code, never read from config.
export function buildWebhookApp(options: { pool: Pool; config: Config; log?: (line: string) => void;
  check?: (eventId: string, deadline: number) => Promise<JoinOutcome>; failClosed?: (item: FailClosedItem) => Promise<void>;
  createRemovalRetries?: ReturnType<typeof joinChecker>["createRemovalRetries"];
  controls?: { drop?: () => boolean } }): FastifyInstance {
  const { pool, config } = options;
  requireTestControls(config, options.controls);
  const logging = createLogging(options.log ?? (() => undefined));
  const receiver = new WebhookReceiver(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  const verifier = new TokenVerifier(config.LIVEKIT_API_KEY, config.LIVEKIT_API_SECRET);
  // receive() verifies and decodes in one step. When it fails, tell a bad signature from a signed body that cannot
  // be decoded (F-T-019-1001): only the second is a malformed event.
  const isSigned = async (raw: Buffer, authorization: string): Promise<boolean> => {
    try {
      const claims = await verifier.verify(authorization, JWT_CLOCK_TOLERANCE_SECONDS);
      return claims.sha256 === createHash("sha256").update(raw).digest("base64");
    } catch {
      return false;
    }
  };
  const app = Fastify<RawServerDefault>({
    loggerInstance: logging.logger,
    logController: new LogController({ disableRequestLogging: true }),
    exposeHeadRoutes: false,
    bodyLimit: MAX_WEBHOOK_BODY_BYTES,
  });
  const retries = options.createRemovalRetries?.(logging.warnUnpersistedRemoval);
  if (retries) app.addHook("onClose", retries.close);
  const remove = retries?.failClosed ?? options.failClosed;
  // A leave closes its attendance row and does nothing else: never the inbox, never a removal. It is answered 204 also
  // when the write fails. LiveKit sends one room's events one after another and retries a 503 for about 15 s, so a failed
  // leave would hold the joins behind it, and a join that waits more than 30 s is dropped unchecked. A row left open ends
  // as "unknown".
  const leave = async (event: WebhookEvent): Promise<void> => {
    const callId = target(event.room?.name);
    const roomSid = target(event.room?.sid);
    const participantSid = target(event.participant?.sid);
    if (!callId || !roomSid || !participantSid) return;
    await closeAttendance(pool, { callId, roomSid, participantSid }).catch(() => logging.warnAttendanceUnwritten());
  };
  // Empty bodies only: no request, header, token or exception dump reaches a response or a log line.
  const respond = (reply: FastifyReply, status: number) => reply.code(status).send();
  // No per-request records: this app logs fixed-code counts only (F-T-019-1011).
  app.setNotFoundHandler((_request, reply) => respond(reply, 404));
  app.setErrorHandler((error: unknown, _request, reply) => {
    const status = (error as { statusCode?: unknown } | null)?.statusCode;
    return respond(reply, status === 413 || status === 415 ? status : 400);
  });
  // Only the signed media type is parsed, as a raw buffer: the signature covers the exact bytes.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser(MEDIA_TYPE, { parseAs: "buffer", bodyLimit: MAX_WEBHOOK_BODY_BYTES }, (_request, body, done) => done(null, body));
  app.addHook("onRequest", async (request, reply) => {
    if (request.method === "POST" && (!isSignedMediaType(request.raw.rawHeaders) || request.headers["content-encoding"] !== undefined)) {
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
      if (!(await isSigned(raw, authorization))) return respond(reply, 401);
      logging.warnWebhook("livekit_event_malformed");
      return respond(reply, 400);
    }
    const item = project(event);
    if (item === undefined) {
      logging.warnWebhook("livekit_event_malformed");
      return respond(reply, 400);
    }
    if (item === null) {
      if (event.event === "participant_left") await leave(event);
      return respond(reply, 204);
    }
    const deadline = joinClock.now() + config.JOIN_CHECK_LOCK_WAIT_MS;
    const firstSeen = Date.now();
    if (options.controls?.drop?.()) return respond(reply, 204);
    const failClosed = async () => {
      if (item.kind === "participant_joined" && item.identity && item.participantSid) {
        await remove?.({ id: item.id, firstSeen, roomName: item.roomName, roomSid: item.roomSid, identity: item.identity,
          participantSid: item.participantSid });
      }
    };
    // A stale verified event is still processed: the decision is a fresh check at processing time.
    const nowSeconds = BigInt(Math.floor(firstSeen / 1000));
    if (item.createdAt < nowSeconds - STALE_PAST_SECONDS || item.createdAt > nowSeconds + STALE_FUTURE_SECONDS) {
      logging.warnWebhook("livekit_event_stale");
    }
    try {
      await waitForPhase(deadline, (phase) => transact(pool, async (db) => {
        await db.query(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, room_name, room_sid, identity, participant_sid)
          VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (event_id) DO NOTHING`,
        [item.id, item.kind, item.createdAt.toString(), item.roomName, item.roomSid, item.identity, item.participantSid]);
      }, { statementTimeoutMs: INBOX_STATEMENT_TIMEOUT_MS, afterCommit: phase.observeCommit }));
    } catch {
      // Fail closed: the verified target is removed from memory, with no database. Webhook redelivery is not relied on.
      logging.warnWebhook("livekit_inbox_unavailable");
      await failClosed();
      return respond(reply, 503);
    }
    if (options.check) {
      try {
        if (await options.check(item.id, deadline) === "ignored") logging.warnWebhook("livekit_event_ignored");
      } catch {
        logging.warnWebhook("livekit_check_failed");
        await failClosed();
        return respond(reply, 503);
      }
    }
    return respond(reply, 204);
  });

  return app;
}
