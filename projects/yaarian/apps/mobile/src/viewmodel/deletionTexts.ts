/** What a person reads about deleting their account (T-052 E9), word for word. */

/** In Settings and on the suspended screen; on the sign-out question. */
export const DELETE_ENTRY = "Delete my account";
export const DELETE_INSTEAD = "Delete it instead";
export const DELETE_TITLE = "Delete your account?";
/** Each one is an element of its own on the screen. */
export const DELETE_SENTENCES: readonly string[] = [
  "Your profile disappears at once and you are signed out.",
  "Your friends are not told, and your chats disappear for them too.",
  "Within 3 days we erase your chats, for both sides.",
  "Within 30 days we erase your profile, your requests and your calls.",
  "If a call was not closed properly, the record that it took place can stay longer, without anything that was said.",
  "Your name stays taken, so that nobody can pass for you.",
  "We also keep the dates of your account, who blocked whom, and what our team decided about your account.",
  "Reports by you or about you stay for a limited time, with a copy of the message or the bio they are about.",
  "A report that we have to keep as evidence can stay longer, without a fixed end.",
  "A suspension or ban stays.",
  "This can't be undone.",
  "We can't bring the account back.",
  "To come back later you may need a new invitation code.",
];
export const KEEP_ACCOUNT = "Keep my account";
export const DELETE_FOR_GOOD = "Delete for good";
export const DELETING_TEXT = "Deleting your account…";

export const DELETE_UNKNOWN_TEXT = "We don't know if your account was deleted. Please try again.";
export const DELETED_UNERASED_TEXT = "Your account is deleted, but this phone couldn't forget it. It can no longer be opened.";

/** The first button once a request had no answer: the account may be gone, so nothing is said to be kept. */
export const NOT_NOW_INSTEAD = "Not now";

/** In the phone's own language; where that cannot be written, the plain date (F-T-052-113). */
function dateOf(eraseBy: string): string {
  try {
    return new Date(eraseBy).toLocaleDateString(undefined, { dateStyle: "long" });
  } catch {
    return eraseBy.slice(0, 10);
  }
}

/** The date is the server's. */
export const deletedText = (eraseBy: string): string =>
  `Your account is deleted.\nYour chats are erased within 3 days, your profile, requests and calls by ${dateOf(eraseBy)}.\nIf a call was not closed properly, the record that it took place can stay longer.`;
