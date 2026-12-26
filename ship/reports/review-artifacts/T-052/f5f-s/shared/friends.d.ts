import { z } from "zod";
import { type ProfileCard } from "./profiles.js";
/**
 * Friend requests: `POST /v1/friend-requests`, `POST /v1/friend-requests/:id/actions`.
 *
 * Nothing can be exchanged before acceptance. A request carries ONLY a fixed intro prompt chosen from a
 * closed list; there is no free-text field, so a stranger cannot be sent contact details or anything
 * else typed by the sender. A prompt's placeholder (a language or an interest) is filled only from the
 * SENDER's own profile enums, checked with `introUsesSenderProfile`. Clients render the text locally
 * from INTRO_PROMPTS.
 *
 * A request is `pending` until the recipient accepts or declines, the sender cancels, or it expires.
 * Only an accepted request creates a Friendship; only friends can chat (chat.ts) or set call consent
 * (consent.ts). A blocked account cannot send a request to the blocker (server-side; see safety.ts).
 */
export declare const FRIEND_REQUEST_TTL_DAYS = 14;
export declare const FriendRequestStatus: z.ZodEnum<{
    accepted: "accepted";
    declined: "declined";
    expired: "expired";
    cancelled: "cancelled";
    pending: "pending";
}>;
export type FriendRequestStatus = z.infer<typeof FriendRequestStatus>;
/**
 * The closed list of intro prompts. `{language}` / `{interest}` come from the sender's profile only.
 *
 * Two kinds (T-055): a `hello` says something, a `question` (the app calls sending one a poke) asks something that is easy to
 * answer. Both are the same friend request with the same rules. After the acceptance a question stands on top of the
 * new chat (`Friendship.opener`), so that the first message has something to answer. Questions ask for nothing that tells
 * where or who somebody is, and take nothing for granted about home, faith or family.
 *
 * The list grows. The server knows a new prompt first, then the apps. An app that meets an id it does not know, in a list, an
 * answer to an action, an event or an opener, keeps the request or friendship and reads it as a request without words
 * ("Would like to connect") or as a friendship without an opener; one unknown id never costs a whole list.
 */
export declare const INTRO_PROMPTS: {
    readonly hi_connect: {
        readonly kind: "hello";
        readonly text: "Hi! I'd like to connect";
        readonly placeholder: null;
    };
    readonly say_salaam: {
        readonly kind: "hello";
        readonly text: "Salaam! Nice to meet you";
        readonly placeholder: null;
    };
    readonly new_here: {
        readonly kind: "hello";
        readonly text: "I'm new here and happy to make a friend";
        readonly placeholder: null;
    };
    readonly culture_chat: {
        readonly kind: "hello";
        readonly text: "Want to chat about culture and everyday life?";
        readonly placeholder: null;
    };
    readonly voice_later: {
        readonly kind: "hello";
        readonly text: "Up for a voice chat once we're friends?";
        readonly placeholder: null;
    };
    readonly practise_language: {
        readonly kind: "hello";
        readonly text: "Want to practise {language} together?";
        readonly placeholder: "language";
    };
    readonly same_language: {
        readonly kind: "hello";
        readonly text: "We both speak {language}!";
        readonly placeholder: "language";
    };
    readonly language_exchange: {
        readonly kind: "hello";
        readonly text: "Happy to help with {language} if you help with yours";
        readonly placeholder: "language";
    };
    readonly shared_interest: {
        readonly kind: "hello";
        readonly text: "We share an interest in {interest}";
        readonly placeholder: "interest";
    };
    readonly interest_tips: {
        readonly kind: "hello";
        readonly text: "Would love your {interest} recommendations";
        readonly placeholder: "interest";
    };
    readonly ask_song: {
        readonly kind: "question";
        readonly text: "Which song do you never get tired of?";
        readonly placeholder: null;
    };
    readonly ask_word: {
        readonly kind: "question";
        readonly text: "What is your favourite word in any language?";
        readonly placeholder: null;
    };
    readonly ask_food: {
        readonly kind: "question";
        readonly text: "What do you like to cook, or to eat?";
        readonly placeholder: null;
    };
    readonly ask_film: {
        readonly kind: "question";
        readonly text: "Which film could you watch again and again?";
        readonly placeholder: null;
    };
    readonly ask_day: {
        readonly kind: "question";
        readonly text: "Which day of the year do you look forward to?";
        readonly placeholder: null;
    };
    readonly ask_smile: {
        readonly kind: "question";
        readonly text: "What made you smile this week?";
        readonly placeholder: null;
    };
    readonly ask_learn: {
        readonly kind: "question";
        readonly text: "What would you like to learn this year?";
        readonly placeholder: null;
    };
    readonly ask_day_off: {
        readonly kind: "question";
        readonly text: "What does your perfect day off look like?";
        readonly placeholder: null;
    };
    readonly ask_tea: {
        readonly kind: "question";
        readonly text: "Tea or coffee, and how do you make it?";
        readonly placeholder: null;
    };
    readonly ask_saying: {
        readonly kind: "question";
        readonly text: "Which saying did you hear most when you grew up?";
        readonly placeholder: null;
    };
};
export type IntroPromptId = keyof typeof INTRO_PROMPTS;
export declare const INTRO_PROMPT_IDS: [IntroPromptId, ...IntroPromptId[]];
export declare const IntroPromptId: z.ZodEnum<{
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
type IntroSelection = {
    introPromptId: IntroPromptId;
    introLanguage?: string | undefined;
    introInterest?: string | undefined;
};
export declare const FriendRequestCreate: z.ZodObject<{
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
    to: z.ZodString;
}, z.core.$strict>;
export type FriendRequestCreate = z.infer<typeof FriendRequestCreate>;
export declare const FriendRequest: z.ZodObject<{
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
export type FriendRequest = z.infer<typeof FriendRequest>;
/** Server check: the placeholder value must come from the SENDER's own profile languages/interests. */
export declare function introUsesSenderProfile(selection: IntroSelection, sender: Pick<ProfileCard, "languages" | "interests">): boolean;
/** Renders the intro text locally from the closed prompt list (never from user text). */
export declare function renderIntro(selection: IntroSelection): string;
/** accept/decline: recipient only. cancel: sender only. Allowed only while `pending`. */
export declare const FriendRequestAction: z.ZodObject<{
    requestId: z.ZodString;
    action: z.ZodEnum<{
        accept: "accept";
        decline: "decline";
        cancel: "cancel";
    }>;
}, z.core.$strict>;
export type FriendRequestAction = z.infer<typeof FriendRequestAction>;
export declare const FriendshipOpener: z.ZodObject<{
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
    askedBy: z.ZodString;
}, z.core.$strict>;
export type FriendshipOpener = z.infer<typeof FriendshipOpener>;
/**
 * Friendships: `GET /v1/friendships` lists the caller's active friendships.
 *
 * Unfriend: `DELETE /v1/friendships/:friendshipId`, no body, `204` on success (T-027; D-055, D-061).
 * - One transaction: the server removes the friendship, deletes both sides' call consent and ends any ringing or
 *   accepted call between the pair. All of it commits together or not at all; LiveKit room cleanup runs after the
 *   commit and never changes the response.
 * - Call end (D-054, D-080): a call still live after the usual expiry checks ends like an ordinary user action. An
 *   accepted call ends as `call.ended` with reason `hangup`; a ringing call ends as `call.cancelled` if the unfriender
 *   is the caller and `call.declined` if the unfriender is the callee. The call's state, a later `GET` of it and a
 *   repeated action on it answer as after that ordinary action, with the same payload as the call action route's.
 *   If the ring deadline or the call's duration limit is reached first, the normal expiry or end applies instead
 *   (`call.expired`, `call.missed`, or `ended`). Unfriend adds no push of its own.
 * - The call event goes, best effort (M1 delivery model), to every connected session of both accounts, including the
 *   unfriender's other sessions. No friendship, consent or request event is sent to anyone (DQ-3 (a)); the
 *   unfriender's other sessions drop the friendship on their next REST resync.
 * - Idempotent: either party unfriending a friendship that is already removed (by either side's unfriend or by a block
 *   from either side) also answers `204` and changes nothing. An unknown well-formed id, or a friendship the caller was
 *   never part of, answers `404 not_found`; an inactive caller answers `401`.
 * - The ex-friend is not told: no event or push about the friendship or consent (consent stays private, consent.ts).
 *   Apart from the end of a call that was live at the moment of the unfriend (above), everything the ex-friend can
 *   observe about the old friendship is the same as after a block (D-080): it disappears from their next
 *   `GET /v1/friendships`, and chat reads and writes, consent reads and writes and call creation on it answer
 *   `404 not_found` (these routes require an active friendship; only `DELETE` accepts a removed one, as above).
 * - Chat history (DQ-1 (a)): messages stay on the server, unreachable through the API for both sides, until the
 *   data-retention work deletes them. A later re-friend creates a new friendship id with an empty history, not warmed
 *   up and with no consent.
 * - Unlike block, unfriend does not stop new friend requests (DQ-2 (a)). So the request path can tell an unfriend from
 *   a block; this is accepted because unfriend is not a safety action and the request path's `404` is also given for
 *   an inactive or non-adult account, so it does not identify a block. The unfriend/block privacy test excludes the
 *   request path for this reason.
 */
export declare const Friendship: z.ZodObject<{
    id: z.ZodString;
    friend: z.ZodString;
    friendHandle: z.ZodString;
    since: z.ZodISODateTime;
    opener: z.ZodOptional<z.ZodObject<{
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
        askedBy: z.ZodString;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type Friendship = z.infer<typeof Friendship>;
/**
 * The answer to `POST /v1/friend-requests/:id/actions`: the request as it stands now and, after an `accept`, the friendship
 * that this very action made, as the caller's list shows it. The one who accepts opens the new chat from it (T-055): the
 * list is cut off at the server's limit, oldest first, so somebody with many friends would not find the new one there
 * (F-T-055-153). Only this answer carries it, no event and no list of requests. Who loses the answer looks at the list:
 * accepting again says `409 conflict`, as before.
 *
 * The server sends the friendship first, then the apps demand it: an app of today drops a field that it does not know, but
 * an app that reads this answer fails on an accepted request without a friendship.
 */
export declare const FriendRequestAnswer: z.ZodObject<{
    friendship: z.ZodOptional<z.ZodObject<{
        id: z.ZodString;
        friend: z.ZodString;
        friendHandle: z.ZodString;
        since: z.ZodISODateTime;
        opener: z.ZodOptional<z.ZodObject<{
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
            askedBy: z.ZodString;
        }, z.core.$strict>>;
    }, z.core.$strict>>;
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
export type FriendRequestAnswer = z.infer<typeof FriendRequestAnswer>;
export {};
