/** What a suspended or banned person reads (T-053 S2a2), word for word. */
import type { AccountStatusReason } from "@yaarian/shared";

import type { Barred, BarredStatus } from "../session/authController";

/** Where to write to us: a question to the user, to be filled before release (T-053 S2b). Null shows nothing. */
export const CONTACT_ADDRESS: string | null = null;

export const SIGN_OUT_WARNING = "If you sign out, you may not get back into this account.";
const NOT_LOADED = "We can't load the details right now.";
const BANNED = "Your account can no longer be used, because it broke our rules.";
/** To be young breaks no rule: the sentence does not say that one was broken. */
const BANNED_FOR_AGE = "Your account can no longer be used. Yaarian is for adults only.";

/** A review has no sentence of its own: any other would claim that rules were broken. */
const REASON: Record<AccountStatusReason, string | null> = {
  rules: "Reason: our rules were broken.",
  harassment: "Reason: insults or harassment.",
  spam: "Reason: advertising or unwanted messages.",
  adults_only: "Yaarian is for adults only.",
  review: null,
};

/** The end, in the phone's own language and time. */
const when = (until: string): string => new Date(until).toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });

function statusLines(status: BarredStatus): (string | null)[] {
  if (status.status === "banned") return [status.reason === "adults_only" ? BANNED_FOR_AGE : BANNED];
  const reason = REASON[status.reason];
  if (status.until !== null) return [`Your account is suspended until ${when(status.until)}.`, reason];
  return status.reason === "review" ? ["Your account is suspended while we look into something."] : ["Your account is suspended.", reason];
}

/** The screen's words; null while the first question has had no answer. */
export function suspendedText({ status, unanswered }: Barred): string | null {
  if (status === null) return unanswered ? `Your account is suspended. ${NOT_LOADED}` : null;
  return [...statusLines(status), unanswered ? NOT_LOADED : null].filter((line) => line !== null).join("\n");
}
