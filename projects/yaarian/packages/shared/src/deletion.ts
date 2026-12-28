/**
 * Deleting one's own account (T-052): `DELETE /v1/account`, signed in, without a body.
 *
 * With the 200 the account is closed for good: every sign-in has ended, open requests and a live call have ended, and nobody
 * sees the person any more. To everybody else it looks as after a block, and nobody is told. The app clears its own data only
 * after this answer.
 *
 * For 24 hours the sign-in that deleted the account gets the same 200 again from this route, and 401 from every other one. So:
 * - 401 here: the sign-in is over and this route knows nothing of a deletion by it. The app says that the sign-in has ended and
 *   does not claim that the account was deleted.
 * - 429: THIS request changed nothing. An earlier one, whose answer was lost, may have deleted the account.
 * - 503, anything else, or no answer: nobody knows; the server may have stored the deletion and lost its own answer. The app
 *   keeps its sign-in, says so, and lets the person ask again.
 * - While a deletion is out or its end is not known, a 401 to ANOTHER request may be the deletion's own effect. Before the app
 *   forgets its key it asks this route once more with the same key; a key that has got a 401 can delete nothing.
 * - The doubt ends with an answer of this route, or when the account shows that it is alive: a status `active` or a renewal that
 *   was ASKED at least 30 seconds after the last deletion request was given up. An earlier one may have overtaken a request
 *   that was still on its way.
 * An app that was closed before it had the answer, and is started again, learns only that its sign-in is over.
 *
 * A suspended or banned person may delete too and gets no 403 here; the suspension or ban goes on for the phone. An app that is
 * too old is not refused either (`access.ts`). A deletion cannot be taken back.
 */
import { z } from "zod";

import { UtcTimestamp } from "./common.js";

/**
 * `eraseBy`: the time by which profile, chats, calls and requests are erased from the running system; chats go earlier. This is
 * what the finished erasing does (T-052); the backend README says which part of it runs today. The server chooses the time, and
 * an app takes the date from here. What stays longer:
 * - the bare account with its dates and its handle, so that nobody else takes the handle; and who blocked whom;
 * - reports by and about the person, for the time of reports, each with its copy of the message or the bio it is about, or of
 *   four facts of the call: its kind, when, whether it was answered and who called. One that must be preserved stays for longer;
 * - the record that a call took place, if that call was not closed properly;
 * - after a suspension or ban what is needed to refuse the phone; and what staff decided about the account, without a name.
 *
 * The answer carries no id and no name. This field stays for good; a later one may come beside it.
 */
export const AccountDeleted = z.strictObject({ eraseBy: UtcTimestamp });
export type AccountDeleted = z.infer<typeof AccountDeleted>;
