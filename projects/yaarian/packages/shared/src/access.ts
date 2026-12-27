/**
 * Who may come in, and with which app (T-051): the invitation code of a registration, and the version that the app says with
 * every request. Both travel in headers, so no request body changes. A server can run without either.
 */
import { z } from "zod";

/**
 * The two refusals, each as `{ "error": <word> }` with status 403. Neither says anything about an account, and neither ends a
 * sign-in: the app keeps its key. They are not 403 `suspended`, and an app must not treat them as that. The body is exactly
 * this, for good: a further key beside `error` would make the refusal unreadable for the apps that are out.
 */
export const AccessRefusal = z.enum(["invitation_required", "client_too_old"]);
export type AccessRefusal = z.infer<typeof AccessRefusal>;

/**
 * The code of an invitation, sent with `POST /v1/accounts`. It is good for one account.
 *
 * Where the server asks for codes, a phone WITHOUT a living account needs one: a phone that never had an account, and one
 * whose accounts are all closed. A phone with a living account needs none; a code that it sends is not looked at and not used
 * up. So a registration whose reply was lost can simply be sent again.
 *
 * A missing, malformed, unknown, used, expired or withdrawn code gets the same 403 `invitation_required`: the answer never
 * says which. It comes before the server says whether the handle is taken, and a registration that then fails (the handle is
 * taken) does not use the code up. Of two phones that register with one code at the same time, one succeeds.
 *
 * The app does not know whether a code is needed. It registers without one, and asks the person for it after this answer.
 */
export const INVITATION_HEADER = "Invitation-Code";

/**
 * 16 characters of Crockford's Base32 (no I, L, O, U): 80 random bits. The header carries exactly this form; people see it in
 * four groups with hyphens. A code is a secret until it is used: the server keeps only a hash, and neither side logs it.
 */
export const InvitationCode = z
  .string()
  .regex(/^[0-9A-HJKMNP-TV-Z]{16}$/, "must be a 16-character invitation code");
export type InvitationCode = z.infer<typeof InvitationCode>;

// Blanks, hyphens, dashes and the minus sign; then the invisible marks that a chat may put into or around a text.
const NOT_OF_THE_CODE = /[\s\-\u2010-\u2015\u2212\u00ad\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

/**
 * What a person typed or pasted, as a code: blanks, dashes, invisible marks, small letters and look-alikes do not matter.
 * Null: not a code.
 */
export function readInvitationCode(typed: string): InvitationCode | null {
  const plain = typed.replace(NOT_OF_THE_CODE, "").toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1");
  return InvitationCode.safeParse(plain).data ?? null;
}

/**
 * The app's version (`ClientVersion`), sent with every HTTP request, signed in or not. The WebSocket does not carry it.
 *
 * A server that has a lowest version answers an older app, and one that says no version or a malformed one, 403
 * `client_too_old`. The app then shows "Please update Yaarian", and starts nothing new. A call that is running goes on, and
 * the notice waits for its end.
 *
 * The server NEVER refuses in this way what protects a person, ends something, or keeps what is there: a block, a report,
 * taking back a consent, switching off calls or practice, declining, cancelling or ending a call or a request, everything
 * that a running call needs, renewing the sign-in and ending it, deleting the account, and reading its status. NOR does it refuse the
 * reads by which a person gets there, also after a new start of the app: the own profile, call settings and practice state,
 * the friends with their chats and consents, the requests of both kinds, and the profile of one person. An app that is too old
 * must still be able to do these, and tries them although it has had this answer.
 *
 * Refused is what begins something new: a registration, a change of the profile, discovery, a new friend request, a message, a
 * new call, a new talk request. An act on a request or call that is already there stays open whole, accepting it too: the
 * server does not look into it, because a refused "decline" or "end" would be worse. `GET /v1/catalog` is refused too, and needs no sign-in, for good: it is how an app asks whether it is
 * still too old.
 *
 * The version is used for this comparison only. It is not logged with an account, and says nothing about the phone.
 */
export const CLIENT_VERSION_HEADER = "Client-Version";
