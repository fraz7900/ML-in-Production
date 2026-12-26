import { z } from "zod";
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
export declare const ConsentCounter: z.ZodInt;
export type ConsentCounter = z.infer<typeof ConsentCounter>;
/** Server era: changes only at a restore barrier (W4). */
export declare const ConsentEra: z.ZodInt;
export type ConsentEra = z.infer<typeof ConsentEra>;
/** Random per-installation, per-friendship writer nonce, or a per-tap op nonce (UUID v4). */
export declare const ConsentNonce: z.ZodUUID;
export type ConsentNonce = z.infer<typeof ConsentNonce>;
/** Request header on GET `/v3/.../call-consent` naming the caller's writer (W2). Header names are case-insensitive. */
export declare const CONSENT_WRITER_HEADER: "consent-writer";
/** Body for PUT `/v3/friendships/:id/call-consent`. Its friendship ID must match the path. */
export declare const OrderedConsentUpdate: z.ZodObject<{
    friendshipId: z.ZodString;
    enabled: z.ZodBoolean;
    writer: z.ZodUUID;
    op: z.ZodUUID;
    writeSeq: z.ZodInt;
    base: z.ZodInt;
    era: z.ZodInt;
}, z.core.$strict>;
export type OrderedConsentUpdate = z.infer<typeof OrderedConsentUpdate>;
/**
 * A v2 offer plus ordering metadata. `ownVersion` counts the viewer's own committed consent writes for this friendship
 * (incremented even on a no-op write); the friend's actions never change it.
 */
export declare const OrderedConsentOffer: z.ZodObject<{
    friendshipId: z.ZodString;
    mine: z.ZodBoolean;
    mutual: z.ZodBoolean;
    warmedUp: z.ZodBoolean;
    receipt: z.ZodString;
    era: z.ZodInt;
    ownVersion: z.ZodInt;
}, z.core.$strict>;
export type OrderedConsentOffer = z.infer<typeof OrderedConsentOffer>;
/**
 * 200 response to GET and PUT `/v3/friendships/:id/call-consent`. `high` is the highest write sequence the server
 * has accepted from the requesting writer (0 if none).
 */
export declare const OrderedConsentReply: z.ZodObject<{
    offer: z.ZodObject<{
        friendshipId: z.ZodString;
        mine: z.ZodBoolean;
        mutual: z.ZodBoolean;
        warmedUp: z.ZodBoolean;
        receipt: z.ZodString;
        era: z.ZodInt;
        ownVersion: z.ZodInt;
    }, z.core.$strict>;
    high: z.ZodInt;
}, z.core.$strict>;
export type OrderedConsentReply = z.infer<typeof OrderedConsentReply>;
export declare const OrderedConsentConflictReason: z.ZodEnum<{
    era: "era";
    duplicate: "duplicate";
    sequence: "sequence";
    unseen: "unseen";
    warmup: "warmup";
}>;
export type OrderedConsentConflictReason = z.infer<typeof OrderedConsentConflictReason>;
/**
 * 409 response to PUT `/v3/friendships/:id/call-consent`. Only `warmup` uses `not_warmed_up`; every other reason uses
 * `conflict`. `high` is scoped to the requesting writer and `ownVersion` to the viewer.
 */
export declare const OrderedConsentConflict: z.ZodObject<{
    error: z.ZodEnum<{
        not_warmed_up: "not_warmed_up";
        conflict: "conflict";
    }>;
    reason: z.ZodEnum<{
        era: "era";
        duplicate: "duplicate";
        sequence: "sequence";
        unseen: "unseen";
        warmup: "warmup";
    }>;
    high: z.ZodInt;
    ownVersion: z.ZodInt;
    era: z.ZodInt;
}, z.core.$strict>;
export type OrderedConsentConflict = z.infer<typeof OrderedConsentConflict>;
/**
 * Versioned example payloads for backend and mobile tests (T-030 slice 1). Low-entropy values on purpose. Every entry
 * parses with its schema (checked in consent-ordered.test.ts); treat them as read-only.
 */
export declare const ORDERED_CONSENT_FIXTURES_VERSION: 1;
export declare const orderedConsentFixtures: Readonly<{
    version: 1;
    update: Readonly<{
        friendshipId: string;
        enabled: true;
        writer: "00000000-0000-4000-8000-000000000001";
        op: "00000000-0000-4000-8000-000000000002";
        writeSeq: 1;
        base: 0;
        era: 1;
    }>;
    offer: Readonly<{
        readonly friendshipId: string;
        readonly mine: true;
        readonly mutual: false;
        readonly warmedUp: true;
        readonly receipt: string;
        readonly era: 1;
        readonly ownVersion: 1;
    }>;
    reply: Readonly<{
        offer: {
            readonly friendshipId: string;
            readonly mine: true;
            readonly mutual: false;
            readonly warmedUp: true;
            readonly receipt: string;
            readonly era: 1;
            readonly ownVersion: 1;
        };
        high: 1;
    }>;
    conflict: Readonly<{
        error: "conflict";
        reason: "sequence";
        high: 2;
        ownVersion: 1;
        era: 1;
    }>;
    event: Readonly<{
        v: 3;
        eventId: `evt_${string}`;
        type: "consent.updated";
        offer: {
            readonly friendshipId: string;
            readonly mine: true;
            readonly mutual: false;
            readonly warmedUp: true;
            readonly receipt: string;
            readonly era: 1;
            readonly ownVersion: 1;
        };
    }>;
}>;
