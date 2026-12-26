/**
 * What a suspended or banned person may learn about their own account (T-053).
 *
 * A signed-in request answered 401 `unauthorized` means that this sign-in is over: the app forgets its key (while a deletion
 * has no answer it asks once more first: `deletion.ts`). 403
 * `suspended` means that the sign-in is valid and the account suspended or banned: the app keeps its key, closes everything
 * that runs, and asks here for more. The 403 carries nothing but the word. While suspended or banned a person may read this
 * status, renew the sign-in and end it, and delete the account (`deletion.ts`); every other request gets the 403.
 *
 * Nobody else can read any of this: to other people the person looks as after a block, a closing or a sign-out.
 */
import { z } from "zod";
/**
 * Why, in broad words:
 * - `rules`: our rules were broken, nothing more is said. The preset for every kind of case, and the ONLY word for a grave
 *   one (danger to a child or to life): a word that is used only for grave cases would itself be a warning.
 * - `review`: somebody is still looking into it.
 * - `harassment`: insults or harassment. `spam`: advertising, or writing to many people without being asked.
 * - `adults_only`: the account may belong to somebody under 18. Yaarian is for adults.
 *
 * The words never say that somebody has reported the person. An app must show a word that it does not know as `rules`; this
 * schema refuses such a word, so the app reads the reason with `AccountStatusReason.catch("rules")` and not through the view
 * alone. Otherwise a word added later would make the whole answer unreadable for an older app.
 */
export declare const AccountStatusReason: z.ZodEnum<{
    rules: "rules";
    review: "review";
    harassment: "harassment";
    spam: "spam";
    adults_only: "adults_only";
}>;
export type AccountStatusReason = z.infer<typeof AccountStatusReason>;
/**
 * `GET /v1/account/status`. `until` is null for a suspension without a set end: it lasts until somebody lifts it. A time that
 * has just passed is possible: the end is written by a loop of the server (T-053 S3), some seconds late, and before that loop
 * exists by nobody. The app then asks again and never opens by its own clock.
 */
export declare const AccountStatusView: z.ZodDiscriminatedUnion<[z.ZodObject<{
    status: z.ZodLiteral<"active">;
}, z.core.$strict>, z.ZodObject<{
    status: z.ZodLiteral<"suspended">;
    until: z.ZodNullable<z.ZodISODateTime>;
    reason: z.ZodEnum<{
        rules: "rules";
        review: "review";
        harassment: "harassment";
        spam: "spam";
        adults_only: "adults_only";
    }>;
}, z.core.$strict>, z.ZodObject<{
    status: z.ZodLiteral<"banned">;
    reason: z.ZodEnum<{
        rules: "rules";
        review: "review";
        harassment: "harassment";
        spam: "spam";
        adults_only: "adults_only";
    }>;
}, z.core.$strict>], "status">;
export type AccountStatusView = z.infer<typeof AccountStatusView>;
