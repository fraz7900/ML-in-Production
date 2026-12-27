/** What a person reads about keeping or losing their account (T-048 design, section 6), word for word. */

export const REGISTER_ADVICE =
  "Only this phone can open your account. If you sign out, delete the app or lose the phone, you may not get back in, and we can't help you with that yet.";

export const SIGN_OUT_TITLE = "Sign out for good?";
export const SIGN_OUT_TEXT =
  "You can't get back into this account. Most people will no longer see your profile. Your friends, and people with an open friend request, still can. Friends can write to you, but you won't get it. Signing out doesn't delete your account. If you only want a break, just close the app, don't delete it.";
export const STAY_SIGNED_IN = "Stay signed in";
export const SIGN_OUT_FOR_GOOD = "Sign out for good";

/** The saved account cannot be read; also the question before it is given up. */
export const STORAGE_READ_TEXT =
  "This phone can't open your account right now. Unlock or restart the phone and try again first. If you go on, you lose the account with its friends and chats.";
export const TRY_AGAIN = "Try again";
export const MAKE_NEW_ACCOUNT = "Make a new account";
export const GIVE_UP = "Give up this account";

/** The registration: the phone has an account, and the answers that are not a form's own mistake. */
export const EXISTING_ACCOUNT_TITLE = "Close your old account?";
export const EXISTING_ACCOUNT_TEXT =
  "This phone already has an account. If you make a new one, the old account is closed for good, with its friends and chats. This can't be undone.";
export const GO_BACK = "Go back";
export const CLOSE_AND_MAKE = "Close it and make a new one";
export const HANDLE_TAKEN_TEXT = "That handle is taken. Please choose another one.";
export const TOO_MANY_TEXT = "Too many new accounts or tries on this phone. Wait a few minutes. If that doesn't help, it can take up to 30 days.";
export const BARRED_PHONE_TEXT = "You can't make a new account on this phone.";

export const SESSION_ENDED_TEXT = "This phone can no longer open your account, and there is no way back into it yet. You may be able to make a new account.";
export const STORAGE_SAVING_TEXT = "Saving your account on this phone…";
export const STORAGE_SAVE_TEXT = "You're in, but this phone couldn't save your account. If you close the app, you may lose it for good.";
export const STORAGE_CLEAR_TEXT = "You're signed out, but this phone couldn't forget your account. It may open again next time.";
// Also read by one who is suspended or has no profile (F-T-048-478), so it claims no visibility.
export const SIGN_OUT_UNCONFIRMED_TEXT = "You're signed out on this phone, but our server didn't confirm it. If others could see your profile, friends still can, and others may find it for up to a year.";
