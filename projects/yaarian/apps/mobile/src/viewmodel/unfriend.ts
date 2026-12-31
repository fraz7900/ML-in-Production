import { ApiError } from "../api/errors";
import { BLOCK_CHAT_TEXT, BLOCK_REPORT_FIRST_TEXT } from "./block";
import { errorText } from "./errorText";

export const REMOVE_FRIEND_LABEL = "Remove friend";
export const KEEP_FRIEND_LABEL = "Keep";
export const removeTitle = (name: string): string => `Remove ${name}?`;
export const removeText = (name: string): string =>
  [
    "You won't be friends any more.",
    BLOCK_CHAT_TEXT,
    `We don't send ${name} a message about it.`,
    "You can become friends again later, with a new, empty chat.",
    BLOCK_REPORT_FIRST_TEXT,
  ].join("\n");
export const removedText = (name: string): string => `${name} is not your friend any more.`;

/** A 4xx answer refuses the request; after anything else (503, no answer) the friend may be removed. */
export const removeRefused = (error: unknown): boolean => error instanceof ApiError && error.status >= 400 && error.status < 500;
export const removeFailureText = (name: string, error: unknown): string =>
  error instanceof ApiError && removeRefused(error) ? errorText(error.code) : `We don't know if ${name} was removed. Please try again.`;

/** `sent`: the request is out. The other three are what became of it. */
export type RemovalStep = "sent" | "removed" | "refused" | "unknown";
