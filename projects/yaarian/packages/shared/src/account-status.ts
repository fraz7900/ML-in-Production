/**
 * What a suspended or banned person may learn about their own account (T-053).
 *
 * A signed-in request answered 401 `unauthorized` means that this sign-in is over: the app forgets its key. 403
 * `suspended` means that the sign-in is valid and the account suspended or banned: the app keeps its key, closes everything
 * that runs, and asks here for more. The 403 carries nothing but the word. While suspended or banned a person may read this
 * status, renew the sign-in and end it; every other request gets the 403.
 *
 * Nobody else can read any of this: to other people the person looks as after a block, a closing or a sign-out.
 */
import { z } from "zod";

import { UtcTimestamp } from "./common.js";

/**
 * Why, in broad words. `rules` is what staff get as the preset, for every kind of case: a word that is only used for grave
 * cases would itself be a warning. `review`: somebody is still looking into it. An app that does not know a word shows it as
 * `rules`, so a word added later never breaks an older app. The words never say that somebody has reported the person.
 */
export const AccountStatusReason = z.enum(["rules", "review", "harassment", "spam", "adults_only"]);
export type AccountStatusReason = z.infer<typeof AccountStatusReason>;

/**
 * `GET /v1/account/status`. `until` is null for a suspension without a set end: it lasts until somebody lifts it. A time that
 * has just passed is possible, because the server ends a suspension some seconds after its time: the app then asks again and
 * never opens by its own clock.
 */
export const AccountStatusView = z.discriminatedUnion("status", [
  z.strictObject({ status: z.literal("active") }),
  z.strictObject({ status: z.literal("suspended"), until: UtcTimestamp.nullable(), reason: AccountStatusReason }),
  z.strictObject({ status: z.literal("banned"), reason: AccountStatusReason }),
]);
export type AccountStatusView = z.infer<typeof AccountStatusView>;
