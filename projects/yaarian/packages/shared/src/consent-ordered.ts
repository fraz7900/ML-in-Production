import { z } from "zod";

import { FriendshipId } from "./common.js";
import { ConsentReceipt } from "./consent.js";

/**
 * Ordered call consent (v3), additive to v2 (T-030 slice 1; design #106 section 11 W2 at 1f06999; D-136, D-143).
 *
 * Routes: GET and PUT `/v3/friendships/:id/call-consent`. POST `/v2/friendships/:id/call-consent/confirm` keeps its
 * v2 body and result for v3 offers. The v1 and v2 schemas stay unchanged; nothing here replaces them until the v3
 * cutover described in section 11.5 item 4.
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
export const OrderedConsentUpdate = z.strictObject({
  friendshipId: FriendshipId,
  enabled: z.boolean(),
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
