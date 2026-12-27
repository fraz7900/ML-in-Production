import { z } from "zod";

import { AccountId, CallId, MessageId } from "./common.js";

/**
 * Safety: block and report, available from a profile, a chat and a call.
 *
 * Block (`POST /v1/blocks`): the server removes the friendship and both sides' call consent, ends any
 * ringing or active call between the two, cancels pending friend requests, and refuses any new friend
 * request, message or call between them. Only the blocker's sessions get `block.applied`.
 *
 * The blocked account is not told, and a call must not show it (D-345): the call ends exactly as if the blocker had
 * ended it themselves. An accepted call ends as `call.ended` with reason `hangup`; a ringing call ends as
 * `call.cancelled` if the blocker is the caller and `call.declined` if the blocker is the callee. The call's state and
 * every later answer about it are the same as after that act. What the blocked account can see is that the friendship is
 * gone. The call ends in the same request, or some seconds later while the server is still clearing up its room.
 *
 * Report (`POST /v1/reports`): category plus optional text, with the context it was filed from. With context `profile` the
 * server keeps the bio as it stands at that moment with the report (T-055); the app sends nothing for it. A bio that was
 * changed between reading and reporting is therefore kept in its new form.
 */

export const Block = z.strictObject({ accountId: AccountId });
export type Block = z.infer<typeof Block>;

export const ReportContext = z.enum(["profile", "chat", "call"]);
export type ReportContext = z.infer<typeof ReportContext>;

export const ReportCategory = z.enum([
  "harassment",
  "hate",
  "sexual_content",
  "minor_safety",
  "threats_or_violence",
  "self_harm",
  "spam_or_scam",
  "impersonation",
  "other",
]);
export type ReportCategory = z.infer<typeof ReportCategory>;

export const REPORT_TEXT_MAX_LENGTH = 1000;

export const Report = z
  .strictObject({
    targetAccountId: AccountId,
    context: ReportContext,
    category: ReportCategory,
    text: z.string().trim().min(1).max(REPORT_TEXT_MAX_LENGTH).optional(),
    /** The reported message (context `chat`). */
    messageId: MessageId.optional(),
    /** The reported call (context `call`). */
    callId: CallId.optional(),
  })
  .refine((r) => r.messageId === undefined || r.context === "chat", "messageId is only valid for chat")
  .refine((r) => r.callId === undefined || r.context === "call", "callId is only valid for call");
export type Report = z.infer<typeof Report>;
