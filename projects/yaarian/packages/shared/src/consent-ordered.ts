import { z } from "zod";

import { FriendshipId } from "./common.js";
import { CallConsentUpdate, ConsentReceipt } from "./consent.js";

/**
 * Ordered call consent (v3), additive to v2 (T-030 slice 1; design #106 section 11 W2 at 1f06999; D-136, D-143).
 *
 * Routes: GET and PUT `/v3/friendships/:id/call-consent`, and POST `/v3/friendships/:id/call-consent/confirm`, which
 * takes the v2 body (`CallConsentConfirm`) and returns the v2 result (`CallConsentConfirmed` or
 * `CallConsentConfirmError`). The v1 and v2 schemas and routes stay unchanged until the v3 cutover described in
 * section 11.5 item 4, which then disables the legacy consent routes.
 *
 * Receipts on v3 offers use the v2 `ConsentReceipt` format, but the server seals them with a receipt purpose and key
 * separate per era and per protocol version, so a v2 receipt never confirms a v3 offer, and a receipt from one era
 * never confirms in another (W2, W4).
 *
 * Privacy (PROJECT.md): the writer and op values are random per-resource nonces chosen by one app installation. They
 * carry no device, session or install data, are never echoed back in any response or event, and are never logged.
 * Every counter in a response belongs to the requesting viewer (or to this writer); none reflects the friend's toggle.
 */

/** A non-negative safe integer counter. */
export const ConsentCounter = z.int().nonnegative();
export type ConsentCounter = z.infer<typeof ConsentCounter>;

/** A positive safe integer: write sequence or era. */
const PositiveCount = z.int().positive();

/** Server era: changes only at a restore barrier (W4). */
export const ConsentEra = PositiveCount;
export type ConsentEra = z.infer<typeof ConsentEra>;

/** Random per-installation, per-friendship writer nonce, or a per-tap op nonce (UUID v4). */
export const ConsentNonce = z.uuidv4();
export type ConsentNonce = z.infer<typeof ConsentNonce>;

/** Request header on GET `/v3/.../call-consent` naming the caller's writer (W2). Header names are case-insensitive. */
export const CONSENT_WRITER_HEADER = "consent-writer" as const;

/** Body for PUT `/v3/friendships/:id/call-consent`. Its friendship ID must match the path. */
export const OrderedConsentUpdate = CallConsentUpdate.extend({
  /** The installation's writer nonce for this friendship. */
  writer: ConsentNonce,
  /** A fresh nonce per user tap; retries of the same tap reuse it. */
  op: ConsentNonce,
  /** Strictly increasing per writer; the server refuses a value at or below the writer's highest accepted one. */
  writeSeq: PositiveCount,
  /** The highest `ownVersion` the installation had observed when the tap was made. Never compared for an OFF. */
  base: ConsentCounter,
  era: ConsentEra,
});
export type OrderedConsentUpdate = z.infer<typeof OrderedConsentUpdate>;

/**
 * A v2 offer plus ordering metadata. `ownVersion` counts the viewer's own committed consent writes for this friendship
 * (incremented even on a no-op write); the friend's actions never change it.
 */
export const OrderedConsentOffer = z
  .strictObject({
    friendshipId: FriendshipId,
    mine: z.boolean(),
    mutual: z.boolean(),
    warmedUp: z.boolean(),
    receipt: ConsentReceipt,
    era: ConsentEra,
    ownVersion: ConsentCounter,
  })
  .refine((offer) => offer.mine || !offer.mutual, "mutual consent requires my own consent")
  .refine((offer) => offer.warmedUp || !offer.mine, "call consent requires a warmed-up friendship");
export type OrderedConsentOffer = z.infer<typeof OrderedConsentOffer>;

/**
 * 200 response to GET and PUT `/v3/friendships/:id/call-consent`. `high` is the highest write sequence the server
 * has accepted from the requesting writer (0 if none).
 */
export const OrderedConsentReply = z.strictObject({
  offer: OrderedConsentOffer,
  high: ConsentCounter,
});
export type OrderedConsentReply = z.infer<typeof OrderedConsentReply>;

export const OrderedConsentConflictReason = z.enum(["duplicate", "sequence", "unseen", "era", "warmup"]);
export type OrderedConsentConflictReason = z.infer<typeof OrderedConsentConflictReason>;

/**
 * 409 response to PUT `/v3/friendships/:id/call-consent`. Only `warmup` uses `not_warmed_up`; every other reason uses
 * `conflict`. `high` is scoped to the requesting writer and `ownVersion` to the viewer.
 */
export const OrderedConsentConflict = z
  .strictObject({
    error: z.enum(["conflict", "not_warmed_up"]),
    reason: OrderedConsentConflictReason,
    high: ConsentCounter,
    ownVersion: ConsentCounter,
    era: ConsentEra,
  })
  .refine(
    (conflict) => (conflict.error === "not_warmed_up") === (conflict.reason === "warmup"),
    "only the warmup reason uses not_warmed_up",
  );
export type OrderedConsentConflict = z.infer<typeof OrderedConsentConflict>;

/**
 * Versioned example payloads for backend and mobile tests (T-030 slice 1). Low-entropy values on purpose. Every entry
 * parses with its schema (checked in consent-ordered.test.ts); treat them as read-only.
 */
export const ORDERED_CONSENT_FIXTURES_VERSION = 1 as const;
const fixtureFriendshipId = `fshp_${"s".repeat(22)}`;
const fixtureReceipt = `cr1_${"a".repeat(341)}A`;
const fixtureOffer = {
  friendshipId: fixtureFriendshipId,
  mine: true,
  mutual: false,
  warmedUp: true,
  receipt: fixtureReceipt,
  era: 1,
  ownVersion: 1,
} as const;
export const orderedConsentFixtures = Object.freeze({
  version: ORDERED_CONSENT_FIXTURES_VERSION,
  update: Object.freeze({
    friendshipId: fixtureFriendshipId,
    enabled: true,
    writer: "00000000-0000-4000-8000-000000000001",
    op: "00000000-0000-4000-8000-000000000002",
    writeSeq: 1,
    base: 0,
    era: 1,
  }),
  offer: Object.freeze(fixtureOffer),
  reply: Object.freeze({ offer: fixtureOffer, high: 1 }),
  conflict: Object.freeze({ error: "conflict", reason: "sequence", high: 2, ownVersion: 1, era: 1 }),
  event: Object.freeze({ v: 3, eventId: `evt_${"e".repeat(22)}`, type: "consent.updated", offer: fixtureOffer }),
});
