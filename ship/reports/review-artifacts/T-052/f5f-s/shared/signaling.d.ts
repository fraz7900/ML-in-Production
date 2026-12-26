import { z } from "zod";
/**
 * Server -> client events over the authenticated WebSocket `GET /v1/events` (session token in the
 * `Sec-WebSocket-Protocol` header, never in the URL). Clients act through the REST contracts; the
 * socket only pushes state changes. There are deliberately no queue or match events.
 *
 * Every frame: `v` (protocol version; any other value fails to parse and the client must reconnect
 * after updating), `type` (discriminator) and `eventId`.
 *
 * Delivery rules the server must follow:
 * - friend.request.received: to the recipient; friend.request.updated: to both sides.
 * - talk.request.received: to the recipient, and never for a request that is stored but not shown to them.
 * - talk.request.updated: to both sides, but never to the recipient of a request that was not shown to them, and not to an
 *   account that has just been closed.
 * - consent.updated: always to the toggling account's own sessions; to the friend ONLY when the change
 *   makes consent mutual. Revoking is silent for the friend. When a friendship first becomes warmed up,
 *   each side gets its own projection (`warmedUp: true`, its own `mine`, `mutual: false`).
 *   v1 carries the state and v2 carries the recipient's offer. Confirmations are REST replies only.
 * - call_settings.updated: to the account's own sessions only, and only when its settings revision went up (T-028).
 * - call.*: to both participants, except call.ringing which goes to the callee only.
 * - block.applied: to the blocker's sessions only; the blocked side is never told.
 */
export declare const SIGNALING_PROTOCOL_VERSION: 1;
export declare const SignalingErrorCode: z.ZodEnum<{
    unauthorized: "unauthorized";
    rate_limited: "rate_limited";
    internal: "internal";
    unsupported_version: "unsupported_version";
    not_eligible: "not_eligible";
}>;
export type SignalingErrorCode = z.infer<typeof SignalingErrorCode>;
export declare const ServerEvent: z.ZodDiscriminatedUnion<[z.ZodObject<{
    type: z.ZodLiteral<"friend.request.received">;
    request: z.ZodObject<{
        status: z.ZodEnum<{
            accepted: "accepted";
            declined: "declined";
            expired: "expired";
            cancelled: "cancelled";
            pending: "pending";
        }>;
        createdAt: z.ZodISODateTime;
        expiresAt: z.ZodISODateTime;
        introPromptId: z.ZodEnum<{
            hi_connect: "hi_connect";
            say_salaam: "say_salaam";
            new_here: "new_here";
            culture_chat: "culture_chat";
            voice_later: "voice_later";
            practise_language: "practise_language";
            same_language: "same_language";
            language_exchange: "language_exchange";
            shared_interest: "shared_interest";
            interest_tips: "interest_tips";
            ask_song: "ask_song";
            ask_word: "ask_word";
            ask_food: "ask_food";
            ask_film: "ask_film";
            ask_day: "ask_day";
            ask_smile: "ask_smile";
            ask_learn: "ask_learn";
            ask_day_off: "ask_day_off";
            ask_tea: "ask_tea";
            ask_saying: "ask_saying";
        }>;
        introLanguage: z.ZodOptional<z.ZodString>;
        introInterest: z.ZodOptional<z.ZodString>;
        id: z.ZodString;
        from: z.ZodString;
        to: z.ZodString;
    }, z.core.$strict>;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"friend.request.updated">;
    request: z.ZodObject<{
        status: z.ZodEnum<{
            accepted: "accepted";
            declined: "declined";
            expired: "expired";
            cancelled: "cancelled";
            pending: "pending";
        }>;
        createdAt: z.ZodISODateTime;
        expiresAt: z.ZodISODateTime;
        introPromptId: z.ZodEnum<{
            hi_connect: "hi_connect";
            say_salaam: "say_salaam";
            new_here: "new_here";
            culture_chat: "culture_chat";
            voice_later: "voice_later";
            practise_language: "practise_language";
            same_language: "same_language";
            language_exchange: "language_exchange";
            shared_interest: "shared_interest";
            interest_tips: "interest_tips";
            ask_song: "ask_song";
            ask_word: "ask_word";
            ask_food: "ask_food";
            ask_film: "ask_film";
            ask_day: "ask_day";
            ask_smile: "ask_smile";
            ask_learn: "ask_learn";
            ask_day_off: "ask_day_off";
            ask_tea: "ask_tea";
            ask_saying: "ask_saying";
        }>;
        introLanguage: z.ZodOptional<z.ZodString>;
        introInterest: z.ZodOptional<z.ZodString>;
        id: z.ZodString;
        from: z.ZodString;
        to: z.ZodString;
    }, z.core.$strict>;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"talk.request.received">;
    request: z.ZodObject<{
        id: z.ZodString;
        requester: z.ZodString;
        recipient: z.ZodString;
        status: z.ZodEnum<{
            accepted: "accepted";
            cancelled: "cancelled";
            pending: "pending";
            closed: "closed";
        }>;
        createdAt: z.ZodISODateTime;
        expiresAt: z.ZodISODateTime;
        callId: z.ZodOptional<z.ZodString>;
        kind: z.ZodLiteral<"practice">;
        language: z.ZodString;
        promptId: z.ZodEnum<{
            practice_together: "practice_together";
            practice_beginner: "practice_beginner";
            practice_short: "practice_short";
        }>;
    }, z.core.$strict>;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"talk.request.updated">;
    request: z.ZodObject<{
        id: z.ZodString;
        requester: z.ZodString;
        recipient: z.ZodString;
        status: z.ZodEnum<{
            accepted: "accepted";
            cancelled: "cancelled";
            pending: "pending";
            closed: "closed";
        }>;
        createdAt: z.ZodISODateTime;
        expiresAt: z.ZodISODateTime;
        callId: z.ZodOptional<z.ZodString>;
        kind: z.ZodLiteral<"practice">;
        language: z.ZodString;
        promptId: z.ZodEnum<{
            practice_together: "practice_together";
            practice_beginner: "practice_beginner";
            practice_short: "practice_short";
        }>;
    }, z.core.$strict>;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"chat.message">;
    message: z.ZodObject<{
        id: z.ZodString;
        friendshipId: z.ZodString;
        from: z.ZodString;
        text: z.ZodString;
        sentAt: z.ZodISODateTime;
    }, z.core.$strict>;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"consent.updated">;
    state: z.ZodObject<{
        friendshipId: z.ZodString;
        mine: z.ZodBoolean;
        mutual: z.ZodBoolean;
        warmedUp: z.ZodBoolean;
        revision: z.ZodOptional<z.ZodInt>;
    }, z.core.$strict>;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"call_settings.updated">;
    settings: z.ZodObject<{
        receiveCalls: z.ZodBoolean;
        quietHours: z.ZodNullable<z.ZodObject<{
            startUtcMinute: z.ZodInt;
            endUtcMinute: z.ZodInt;
        }, z.core.$strict>>;
        revision: z.ZodOptional<z.ZodInt>;
    }, z.core.$strict>;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"call.ringing">;
    call: z.ZodObject<{
        id: z.ZodString;
        friendshipId: z.ZodString;
        caller: z.ZodString;
        callee: z.ZodString;
        state: z.ZodEnum<{
            ringing: "ringing";
            accepted: "accepted";
            declined: "declined";
            expired: "expired";
            cancelled: "cancelled";
            ended: "ended";
        }>;
        createdAt: z.ZodISODateTime;
        ringExpiresAt: z.ZodISODateTime;
    }, z.core.$strict>;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"call.accepted">;
    callId: z.ZodString;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"call.declined">;
    callId: z.ZodString;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"call.expired">;
    callId: z.ZodString;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"call.cancelled">;
    callId: z.ZodString;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"call.ended">;
    callId: z.ZodString;
    reason: z.ZodEnum<{
        ended: "ended";
        hangup: "hangup";
        connection_lost: "connection_lost";
    }>;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"block.applied">;
    accountId: z.ZodString;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    type: z.ZodLiteral<"error">;
    code: z.ZodEnum<{
        unauthorized: "unauthorized";
        rate_limited: "rate_limited";
        internal: "internal";
        unsupported_version: "unsupported_version";
        not_eligible: "not_eligible";
    }>;
    refEventId: z.ZodOptional<z.ZodString>;
    v: z.ZodLiteral<1>;
    eventId: z.ZodString;
}, z.core.$strict>], "type">;
export type ServerEvent = z.infer<typeof ServerEvent>;
/** Every event `type` on the wire, for exhaustiveness tests. */
export declare const SERVER_EVENT_TYPES: readonly ["friend.request.received", "friend.request.updated", "talk.request.received", "talk.request.updated", "chat.message", "consent.updated", "call_settings.updated", "call.ringing", "call.accepted", "call.declined", "call.expired", "call.cancelled", "call.ended", "block.applied", "error"];
export type ServerEventType = (typeof SERVER_EVENT_TYPES)[number];
/** Select `yaarian.v2` on `/v1/events` to receive consent offers. */
export declare const SIGNALING_PROTOCOL_VERSION_V2: 2;
export declare const ServerEventV2: z.ZodDiscriminatedUnion<[z.ZodObject<{
    v: z.ZodLiteral<2>;
    eventId: z.ZodString;
    type: z.ZodLiteral<"consent.updated">;
    offer: z.ZodObject<{
        friendshipId: z.ZodString;
        mine: z.ZodBoolean;
        mutual: z.ZodBoolean;
        warmedUp: z.ZodBoolean;
        receipt: z.ZodString;
    }, z.core.$strict>;
}, z.core.$strict>, ...(z.ZodObject<{
    type: z.ZodLiteral<"friend.request.updated">;
    request: z.ZodObject<{
        status: z.ZodEnum<{
            accepted: "accepted";
            declined: "declined";
            expired: "expired";
            cancelled: "cancelled";
            pending: "pending";
        }>;
        createdAt: z.ZodISODateTime;
        expiresAt: z.ZodISODateTime;
        introPromptId: z.ZodEnum<{
            hi_connect: "hi_connect";
            say_salaam: "say_salaam";
            new_here: "new_here";
            culture_chat: "culture_chat";
            voice_later: "voice_later";
            practise_language: "practise_language";
            same_language: "same_language";
            language_exchange: "language_exchange";
            shared_interest: "shared_interest";
            interest_tips: "interest_tips";
            ask_song: "ask_song";
            ask_word: "ask_word";
            ask_food: "ask_food";
            ask_film: "ask_film";
            ask_day: "ask_day";
            ask_smile: "ask_smile";
            ask_learn: "ask_learn";
            ask_day_off: "ask_day_off";
            ask_tea: "ask_tea";
            ask_saying: "ask_saying";
        }>;
        introLanguage: z.ZodOptional<z.ZodString>;
        introInterest: z.ZodOptional<z.ZodString>;
        id: z.ZodString;
        from: z.ZodString;
        to: z.ZodString;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"friend.request.received">;
    request: z.ZodObject<{
        status: z.ZodEnum<{
            accepted: "accepted";
            declined: "declined";
            expired: "expired";
            cancelled: "cancelled";
            pending: "pending";
        }>;
        createdAt: z.ZodISODateTime;
        expiresAt: z.ZodISODateTime;
        introPromptId: z.ZodEnum<{
            hi_connect: "hi_connect";
            say_salaam: "say_salaam";
            new_here: "new_here";
            culture_chat: "culture_chat";
            voice_later: "voice_later";
            practise_language: "practise_language";
            same_language: "same_language";
            language_exchange: "language_exchange";
            shared_interest: "shared_interest";
            interest_tips: "interest_tips";
            ask_song: "ask_song";
            ask_word: "ask_word";
            ask_food: "ask_food";
            ask_film: "ask_film";
            ask_day: "ask_day";
            ask_smile: "ask_smile";
            ask_learn: "ask_learn";
            ask_day_off: "ask_day_off";
            ask_tea: "ask_tea";
            ask_saying: "ask_saying";
        }>;
        introLanguage: z.ZodOptional<z.ZodString>;
        introInterest: z.ZodOptional<z.ZodString>;
        id: z.ZodString;
        from: z.ZodString;
        to: z.ZodString;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"talk.request.received">;
    request: z.ZodObject<{
        id: z.ZodString;
        requester: z.ZodString;
        recipient: z.ZodString;
        status: z.ZodEnum<{
            accepted: "accepted";
            cancelled: "cancelled";
            pending: "pending";
            closed: "closed";
        }>;
        createdAt: z.ZodISODateTime;
        expiresAt: z.ZodISODateTime;
        callId: z.ZodOptional<z.ZodString>;
        kind: z.ZodLiteral<"practice">;
        language: z.ZodString;
        promptId: z.ZodEnum<{
            practice_together: "practice_together";
            practice_beginner: "practice_beginner";
            practice_short: "practice_short";
        }>;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"talk.request.updated">;
    request: z.ZodObject<{
        id: z.ZodString;
        requester: z.ZodString;
        recipient: z.ZodString;
        status: z.ZodEnum<{
            accepted: "accepted";
            cancelled: "cancelled";
            pending: "pending";
            closed: "closed";
        }>;
        createdAt: z.ZodISODateTime;
        expiresAt: z.ZodISODateTime;
        callId: z.ZodOptional<z.ZodString>;
        kind: z.ZodLiteral<"practice">;
        language: z.ZodString;
        promptId: z.ZodEnum<{
            practice_together: "practice_together";
            practice_beginner: "practice_beginner";
            practice_short: "practice_short";
        }>;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"chat.message">;
    message: z.ZodObject<{
        id: z.ZodString;
        friendshipId: z.ZodString;
        from: z.ZodString;
        text: z.ZodString;
        sentAt: z.ZodISODateTime;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call_settings.updated">;
    settings: z.ZodObject<{
        receiveCalls: z.ZodBoolean;
        quietHours: z.ZodNullable<z.ZodObject<{
            startUtcMinute: z.ZodInt;
            endUtcMinute: z.ZodInt;
        }, z.core.$strict>>;
        revision: z.ZodOptional<z.ZodInt>;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call.ringing">;
    call: z.ZodObject<{
        id: z.ZodString;
        friendshipId: z.ZodString;
        caller: z.ZodString;
        callee: z.ZodString;
        state: z.ZodEnum<{
            ringing: "ringing";
            accepted: "accepted";
            declined: "declined";
            expired: "expired";
            cancelled: "cancelled";
            ended: "ended";
        }>;
        createdAt: z.ZodISODateTime;
        ringExpiresAt: z.ZodISODateTime;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call.accepted">;
    callId: z.ZodString;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call.declined">;
    callId: z.ZodString;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call.expired">;
    callId: z.ZodString;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call.cancelled">;
    callId: z.ZodString;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call.ended">;
    callId: z.ZodString;
    reason: z.ZodEnum<{
        ended: "ended";
        hangup: "hangup";
        connection_lost: "connection_lost";
    }>;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"block.applied">;
    accountId: z.ZodString;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"error">;
    code: z.ZodEnum<{
        unauthorized: "unauthorized";
        rate_limited: "rate_limited";
        internal: "internal";
        unsupported_version: "unsupported_version";
        not_eligible: "not_eligible";
    }>;
    refEventId: z.ZodOptional<z.ZodString>;
    eventId: z.ZodString;
    v: z.ZodLiteral<2>;
}, z.core.$strict>)[]], "type">;
export type ServerEventV2 = z.infer<typeof ServerEventV2>;
/**
 * Select `yaarian.v3` on `/v1/events` to receive ordered consent offers (T-030, design #106 W2). It mirrors v2 with
 * `v: 3`, and `consent.updated` carries only the ordered offer. Offers are stamped with the recipient's own counters.
 */
export declare const SIGNALING_PROTOCOL_VERSION_V3: 3;
export declare const ServerEventV3: z.ZodDiscriminatedUnion<[z.ZodObject<{
    v: z.ZodLiteral<3>;
    eventId: z.ZodString;
    type: z.ZodLiteral<"consent.updated">;
    offer: z.ZodObject<{
        friendshipId: z.ZodString;
        mine: z.ZodBoolean;
        mutual: z.ZodBoolean;
        warmedUp: z.ZodBoolean;
        receipt: z.ZodString;
        era: z.ZodInt;
        ownVersion: z.ZodInt;
    }, z.core.$strict>;
}, z.core.$strict>, ...(z.ZodObject<{
    type: z.ZodLiteral<"friend.request.updated">;
    request: z.ZodObject<{
        status: z.ZodEnum<{
            accepted: "accepted";
            declined: "declined";
            expired: "expired";
            cancelled: "cancelled";
            pending: "pending";
        }>;
        createdAt: z.ZodISODateTime;
        expiresAt: z.ZodISODateTime;
        introPromptId: z.ZodEnum<{
            hi_connect: "hi_connect";
            say_salaam: "say_salaam";
            new_here: "new_here";
            culture_chat: "culture_chat";
            voice_later: "voice_later";
            practise_language: "practise_language";
            same_language: "same_language";
            language_exchange: "language_exchange";
            shared_interest: "shared_interest";
            interest_tips: "interest_tips";
            ask_song: "ask_song";
            ask_word: "ask_word";
            ask_food: "ask_food";
            ask_film: "ask_film";
            ask_day: "ask_day";
            ask_smile: "ask_smile";
            ask_learn: "ask_learn";
            ask_day_off: "ask_day_off";
            ask_tea: "ask_tea";
            ask_saying: "ask_saying";
        }>;
        introLanguage: z.ZodOptional<z.ZodString>;
        introInterest: z.ZodOptional<z.ZodString>;
        id: z.ZodString;
        from: z.ZodString;
        to: z.ZodString;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"friend.request.received">;
    request: z.ZodObject<{
        status: z.ZodEnum<{
            accepted: "accepted";
            declined: "declined";
            expired: "expired";
            cancelled: "cancelled";
            pending: "pending";
        }>;
        createdAt: z.ZodISODateTime;
        expiresAt: z.ZodISODateTime;
        introPromptId: z.ZodEnum<{
            hi_connect: "hi_connect";
            say_salaam: "say_salaam";
            new_here: "new_here";
            culture_chat: "culture_chat";
            voice_later: "voice_later";
            practise_language: "practise_language";
            same_language: "same_language";
            language_exchange: "language_exchange";
            shared_interest: "shared_interest";
            interest_tips: "interest_tips";
            ask_song: "ask_song";
            ask_word: "ask_word";
            ask_food: "ask_food";
            ask_film: "ask_film";
            ask_day: "ask_day";
            ask_smile: "ask_smile";
            ask_learn: "ask_learn";
            ask_day_off: "ask_day_off";
            ask_tea: "ask_tea";
            ask_saying: "ask_saying";
        }>;
        introLanguage: z.ZodOptional<z.ZodString>;
        introInterest: z.ZodOptional<z.ZodString>;
        id: z.ZodString;
        from: z.ZodString;
        to: z.ZodString;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"talk.request.received">;
    request: z.ZodObject<{
        id: z.ZodString;
        requester: z.ZodString;
        recipient: z.ZodString;
        status: z.ZodEnum<{
            accepted: "accepted";
            cancelled: "cancelled";
            pending: "pending";
            closed: "closed";
        }>;
        createdAt: z.ZodISODateTime;
        expiresAt: z.ZodISODateTime;
        callId: z.ZodOptional<z.ZodString>;
        kind: z.ZodLiteral<"practice">;
        language: z.ZodString;
        promptId: z.ZodEnum<{
            practice_together: "practice_together";
            practice_beginner: "practice_beginner";
            practice_short: "practice_short";
        }>;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"talk.request.updated">;
    request: z.ZodObject<{
        id: z.ZodString;
        requester: z.ZodString;
        recipient: z.ZodString;
        status: z.ZodEnum<{
            accepted: "accepted";
            cancelled: "cancelled";
            pending: "pending";
            closed: "closed";
        }>;
        createdAt: z.ZodISODateTime;
        expiresAt: z.ZodISODateTime;
        callId: z.ZodOptional<z.ZodString>;
        kind: z.ZodLiteral<"practice">;
        language: z.ZodString;
        promptId: z.ZodEnum<{
            practice_together: "practice_together";
            practice_beginner: "practice_beginner";
            practice_short: "practice_short";
        }>;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"chat.message">;
    message: z.ZodObject<{
        id: z.ZodString;
        friendshipId: z.ZodString;
        from: z.ZodString;
        text: z.ZodString;
        sentAt: z.ZodISODateTime;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call_settings.updated">;
    settings: z.ZodObject<{
        receiveCalls: z.ZodBoolean;
        quietHours: z.ZodNullable<z.ZodObject<{
            startUtcMinute: z.ZodInt;
            endUtcMinute: z.ZodInt;
        }, z.core.$strict>>;
        revision: z.ZodOptional<z.ZodInt>;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call.ringing">;
    call: z.ZodObject<{
        id: z.ZodString;
        friendshipId: z.ZodString;
        caller: z.ZodString;
        callee: z.ZodString;
        state: z.ZodEnum<{
            ringing: "ringing";
            accepted: "accepted";
            declined: "declined";
            expired: "expired";
            cancelled: "cancelled";
            ended: "ended";
        }>;
        createdAt: z.ZodISODateTime;
        ringExpiresAt: z.ZodISODateTime;
    }, z.core.$strict>;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call.accepted">;
    callId: z.ZodString;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call.declined">;
    callId: z.ZodString;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call.expired">;
    callId: z.ZodString;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call.cancelled">;
    callId: z.ZodString;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"call.ended">;
    callId: z.ZodString;
    reason: z.ZodEnum<{
        ended: "ended";
        hangup: "hangup";
        connection_lost: "connection_lost";
    }>;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"block.applied">;
    accountId: z.ZodString;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict> | z.ZodObject<{
    type: z.ZodLiteral<"error">;
    code: z.ZodEnum<{
        unauthorized: "unauthorized";
        rate_limited: "rate_limited";
        internal: "internal";
        unsupported_version: "unsupported_version";
        not_eligible: "not_eligible";
    }>;
    refEventId: z.ZodOptional<z.ZodString>;
    eventId: z.ZodString;
    v: z.ZodLiteral<3>;
}, z.core.$strict>)[]], "type">;
export type ServerEventV3 = z.infer<typeof ServerEventV3>;
