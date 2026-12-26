/**
 * The bio (T-055): a few words of a person about themselves, on the profile card, for everybody who sees that card.
 *
 * It is the only free text that strangers read, so it is short, plain and carries no way to reach the person outside
 * the app. The rules below stop what is written openly (links, addresses, long numbers). They cannot see what is spelled
 * out or hinted at: a report from the profile brings the bio to staff, who can empty it.
 *
 * The app calls `tidyBio` and `bioProblem` while the person writes and says what is wrong; the server applies the same rules
 * to what it gets and answers 400 `invalid_request`. A stored bio is always tidy.
 */
import { z } from "zod";

/** Counted as `bioLength` counts: a letter with its marks may be more than one. */
export const BIO_MAX_LENGTH = 160;

/** Digits that look like a phone number: this many, with only spaces and signs of a number between them. */
const PHONE_DIGITS = 7;
/** Marks on one letter: Arabic script needs up to three, piles of them climb over other people's lines. */
const MAX_MARKS = 4;

export type BioProblem = "too_long" | "characters" | "contact";

export function bioLength(text: string): number {
  return Array.from(text).length;
}

/** One line: every run of spaces, tabs and line breaks becomes one space, none at the ends, letters composed (NFC). */
export function tidyBio(text: string): string {
  return text.normalize("NFC").replace(/\s+/gu, " ").trim();
}

// Control characters, direction signs, and characters without width or picture. The joiners U+200C and U+200D stay: Urdu,
// Persian and many emoji are written with them. Private use, lone halves of a pair, and the object and replacement
// characters go too. Ranges of code points, both ends included.
const NOT_ALLOWED: readonly (readonly [number, number])[] = [
  [0x0000, 0x001f], [0x007f, 0x009f], [0x00ad, 0x00ad], [0x034f, 0x034f], [0x061c, 0x061c], [0x115f, 0x1160],
  [0x17b4, 0x17b5], [0x180b, 0x180f], [0x200b, 0x200b], [0x200e, 0x200f], [0x2028, 0x202e], [0x2060, 0x206f],
  [0x2800, 0x2800], [0x3164, 0x3164], [0xd800, 0xdfff], [0xe000, 0xf8ff], [0xfeff, 0xfeff], [0xffa0, 0xffa0],
  [0xfff0, 0xffff], [0xe0000, 0xe0fff], [0xf0000, 0x10ffff],
];
const MARKS: typeof NOT_ALLOWED = [
  [0x0300, 0x036f], [0x0483, 0x0489], [0x0591, 0x05c7], [0x0610, 0x061a], [0x064b, 0x065f], [0x0670, 0x0670],
  [0x06d6, 0x06ed], [0x1ab0, 0x1aff], [0x1dc0, 0x1dff], [0x20d0, 0x20ff], [0xfe20, 0xfe2f],
];
const JOINERS_ALONE = /(?:\u200c|\u200d){2}|^(?:\u200c|\u200d|\s)+$/u;
const ANY_JOINER = /\u200c|\u200d/gu;

const isIn = (ranges: typeof NOT_ALLOWED, letter: string): boolean => {
  const code = letter.codePointAt(0)!;
  return ranges.some(([first, last]) => code >= first && code <= last);
};

function plainCharacters(text: string): boolean {
  let marks = 0;
  for (const letter of text) {
    if (isIn(NOT_ALLOWED, letter)) return false;
    marks = isIn(MARKS, letter) ? marks + 1 : 0;
    if (marks > MAX_MARKS) return false;
  }
  return !JOINERS_ALONE.test(text);
}

// The digits of Arabic, Persian and Urdu, Hindi and Bengali, each block from its zero on. NFKC has made the wide and the
// ringed ones plain before.
const DIGIT_ZEROS = [0x0660, 0x06f0, 0x0966, 0x09e6];
function plainDigits(text: string): string {
  return Array.from(text, (letter) => {
    const zero = DIGIT_ZEROS.find((first) => letter.codePointAt(0)! >= first && letter.codePointAt(0)! < first + 10);
    return zero === undefined ? letter : String(letter.codePointAt(0)! - zero);
  }).join("");
}

const ADDRESS = /@|:\/\/|\bwww\b/iu;
// Not every "word.word": people forget the space after a full stop. These endings, with nothing of a word behind them, and
// with a space only if one stands before the point too ("in peace. Me too" is a sentence, "example . com" is not).
const SITE = /[a-z0-9](?:\.|\s\.\s?)(?:com|net|org|info|biz|app|dev|io|me|co|tv|gg|ly|xyz|link|site|online|chat|pk|in|uk|us|ca|de|ae)(?![a-z0-9])/iu;
const PHONE = new RegExp(`\\d(?:[\\s().+/\\-\\u2010-\\u2015]*\\d){${PHONE_DIGITS - 1}}`, "u");

/** What is wrong with a tidy text, or null. An empty text is no bio: `null` in `ProfileUpdate` takes the bio away. */
export function bioProblem(text: string): BioProblem | null {
  if (!plainCharacters(text)) return "characters";
  const plain = plainDigits(text.normalize("NFKC").replace(ANY_JOINER, ""));
  if (ADDRESS.test(plain) || SITE.test(plain) || PHONE.test(plain)) return "contact";
  return bioLength(text) > BIO_MAX_LENGTH ? "too_long" : null;
}

export const Bio = z
  .string()
  .min(1)
  // A bound that needs no counting; the rules never look at a longer text.
  .max(BIO_MAX_LENGTH * 2, { abort: true })
  .refine((text) => tidyBio(text) === text, "must be tidy: one line, single spaces, none at the ends, NFC")
  .refine((text) => bioProblem(text) === null, "must be short, plain and without a way to reach the person outside the app");
export type Bio = z.infer<typeof Bio>;
