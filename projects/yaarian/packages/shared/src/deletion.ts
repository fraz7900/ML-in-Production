/**
 * Deleting one's own account (T-052): `DELETE /v1/account`, signed in, without a body.
 *
 * With the 200 the account is closed for good: every sign-in has ended, open requests and a live call have ended, and nobody
 * sees the person any more. To everybody else it looks as after a block, and nobody is told. The app clears its own data only
 * after this answer.
 *
 * Other answers: 401 `unauthorized`, this sign-in is over, by this deletion or otherwise; the app says so and does not claim
 * that the account was deleted. 503: nothing was changed. No answer: the app does not know, keeps its sign-in, and may ask
 * again; for 24 hours after a deletion the same sign-in gets the same 200 again, so a lost answer costs nothing.
 *
 * A suspended or banned person may delete too and gets no 403 here; the suspension or ban goes on for the phone. An app that is
 * too old is not refused either (`access.ts`). A deletion cannot be taken back.
 */
import { z } from "zod";

import { UtcTimestamp } from "./common.js";

/**
 * `eraseBy`: the time by which profile, chats, calls and requests are erased from the running system. The server chooses it,
 * and an app shows this time and no number of its own. A report that somebody sent, with the message it is about, is kept for
 * the time of reports. The answer carries no id and no name.
 */
export const AccountDeleted = z.strictObject({ eraseBy: UtcTimestamp });
export type AccountDeleted = z.infer<typeof AccountDeleted>;
