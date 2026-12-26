import { z } from "zod";
/**
 * Text chat between accepted friends only: `POST /v1/friendships/:friendshipId/messages`.
 * A message is addressed to a friendship, never to an arbitrary account, so there is no way to message
 * someone who has not accepted a friend request. The server rejects sends on a removed (e.g. blocked)
 * friendship.
 */
export declare const CHAT_MESSAGE_MAX_LENGTH = 1000;
export declare const ChatText: z.ZodString;
export declare const SendChatMessage: z.ZodObject<{
    friendshipId: z.ZodString;
    text: z.ZodString;
}, z.core.$strict>;
export type SendChatMessage = z.infer<typeof SendChatMessage>;
export declare const ChatMessage: z.ZodObject<{
    id: z.ZodString;
    friendshipId: z.ZodString;
    from: z.ZodString;
    text: z.ZodString;
    sentAt: z.ZodISODateTime;
}, z.core.$strict>;
export type ChatMessage = z.infer<typeof ChatMessage>;
