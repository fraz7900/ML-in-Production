/**
 * The bio (T-055): a few words of a person about themselves, on the profile card, for everybody who sees that card.
 *
 * It is the only free text that strangers read before a friendship, so it is one short, plain line. The rules below stop
 * the ways of reaching a person outside the app that are written openly: links, addresses, long numbers, in any script and
 * with signs between them. They do NOT stop what is hinted at or spelled out: a name in another app ("insta ..."), "WhatsApp
 * me", an address or a number in words, a number with pictures between its digits or hidden behind years, look-alike letters,
 * rare web endings, a bio that claims to speak for us. For those there are reports: a report from the profile brings the bio
 * to staff, who can empty it.
 *
 * Writing: the app makes the text tidy (`tidyBio`) when it is saved, says what is wrong (`bioProblem`) and sends it only if
 * the person changed it. The server applies the same rules and answers 400 `invalid_request`.
 * Reading: a card carries a `StoredBio`. A bio that was stored under earlier rules stays as it is until the person or staff
 * change it, and is shown as plain text; it never makes a card or a page unreadable.
 */
import { z } from "zod";

/** Counted as `bioLength` counts, on the tidy text: a letter with its marks may be more than one. */
export const BIO_MAX_LENGTH = 160;
/** No tidy bio has more UTF-16 units; a longer text is too long without a look at it. */
const MAX_UNITS = BIO_MAX_LENGTH * 2;

/** Digits that look like a phone number: this many, with only spaces and signs between them. */
const PHONE_DIGITS = 7;
/** Marks on one letter: the scripts that people write with need up to five, piles of them climb over other lines. */
const MAX_MARKS = 5;

export type BioProblem = "too_long" | "characters" | "contact";

export function bioLength(text: string): number {
  return Array.from(text).length;
}

// Signs that nobody sees and that come along when text is copied: soft hyphen, zero width space, direction signs.
const CAME_ALONG = /[\u00ad\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/gu;

/**
 * One line: unseen signs of copied text go, every run of spaces, tabs and line breaks becomes one space, none at the ends,
 * letters composed (NFC).
 */
export function tidyBio(text: string): string {
  return text.replace(CAME_ALONG, "").normalize("NFC").replace(/\s+/gu, " ").trim();
}

// Never in a bio: control, private and format characters, lone halves of a pair. The joiners U+200C and U+200D are format
// characters too, but Urdu, Persian and many emoji are written with them.
const NOT_ALLOWED = /[\p{Cc}\p{Cs}\p{Co}]|(?!\u200c|\u200d)\p{Cf}/u;
// Letters and signs without a picture that the classes above do not know, and the object and replacement characters.
const EMPTY = /\u034f|\u115f|\u1160|\u17b4|\u17b5|[\u180b-\u180d]|\u180f|\u2800|\u3164|\uffa0|\ufffc|\ufffd|\u{16fe4}|\u{1d159}|[\u{e0100}-\u{e01ef}]/u;
const JOINER = /\u200c|\u200d/u;
const VARIATION = /^[\ufe00-\ufe0f]$/u;
const MARK = /^\p{M}$/u;
const VISIBLE = /[^\p{M}\u200c\u200d\s]/u;

function plainCharacters(text: string): boolean {
  if (NOT_ALLOWED.test(text) || EMPTY.test(text) || !VISIBLE.test(text)) return false;
  let marks = 0;
  let before = "";
  for (const letter of text) {
    const joiner = JOINER.test(letter);
    if ((joiner && JOINER.test(before)) || (VARIATION.test(letter) && VARIATION.test(before))) return false;
    // A joiner or a variation sign between marks does not begin a new letter.
    if (MARK.test(letter)) marks += 1;
    else if (!joiner) marks = 0;
    if (marks > MAX_MARKS) return false;
    before = letter;
  }
  return true;
}

const DIGIT = /^\p{Nd}$/u;
/** The digits of one script stand in a row from 0 to 9, and no row touches another one from below. */
function plainDigit(letter: string): string {
  const code = letter.codePointAt(0)!;
  let value = 0;
  while (value < 9 && DIGIT.test(String.fromCodePoint(code - value - 1))) value += 1;
  return String(value);
}

/** The text as an eye reads it: wide, ringed and accented letters plain, no marks (an emoji digit is a digit and marks). */
const asRead = (text: string): string => text.normalize("NFKD").replace(/[\p{M}\u200c\u200d]/gu, "").replace(/\p{Nd}/gu, plainDigit);

// "tea @ 5 pm" is no address: the sign counts only right before a letter or digit.
const ADDRESS = /@[\p{L}\p{N}_]|:\/\/|\bwww\b/iu;
// People forget the space after a full stop ("music.In my free time"), so not every "word.word" is a site. Endings that are
// no English word count in any letters, also with spaces round the point if one stands before it ("example . com"), and so
// does any ending with something behind a stroke ("youtu.be/abc") ...
const SITE =
  /[\p{L}\p{N}](?:[.\u3002]|\s[.\u3002]\s?)(?:com|net|org|info|biz|app|dev|io|co|tv|gg|ly|xyz|ee|ai|pk|uk|ru|ir|sa|ae|gov|edu|fr|nl|eu|jp|cn|nz|bd|lk|np|qa|kw)(?![\p{L}\p{N}])|(?:^|[^\p{L}\p{N}])t\.me(?![\p{L}\p{N}])|[\p{L}\p{N}]\.\p{L}{2,}\/[\p{L}\p{N}@]/iu;
// ... and those that are one count only in small letters, right behind the point.
const SITE_IN_SMALL_LETTERS =
  /[\p{L}\p{N}]{2}[.\u3002](?:in|me|us|de|ca|es|se|ch|br|au|pl|tr|online|chat|link|site|page|bio|club|live|shop|store|blog|world)(?![\p{L}\p{N}])/u;

// Any sign may stand between the digits of a number: spaces, stops, commas of every script, stars, strokes, currency signs.
// Not pictures, because "2 cats, 3 dogs" is written with emoji too.
const LONG_NUMBER = new RegExp(`\\d(?:[\\s\\p{P}\\p{Sm}\\p{Sc}\\p{Sk}]*\\d){${PHONE_DIGITS - 1},}`, "gu");
// What people write about themselves with many digits: years, dates, hours, a round number.
const YEAR = "(?:19|20)\\d\\d";
const DAY = "(?:0?[1-9]|[12]\\d|3[01])";
const MONTH = "(?:0?[1-9]|1[0-2])";
const HOUR = "(?:[01]?\\d|2[0-4])[.:][0-5]\\d";
const HONEST = [
  `${YEAR}(?:[\\s,/\\-\\u2010-\\u2015]+${YEAR})*`,
  `${DAY}([./\\-])${MONTH}\\1${YEAR}`,
  `${MONTH}([./\\-])${DAY}\\1${YEAR}`,
  `${YEAR}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])`,
  `${HOUR}\\s?[\\-\\u2010-\\u2015]\\s?${HOUR}`,
  "\\d{1,3}(?:[\\s,.]000)+",
].map((one) => new RegExp(`^${one}$`, "u"));
/** Between the things of a list or sentence: a sign that ends or parts something, and a space after it. */
const NEXT_THING = /[,;:.!?()\u060c\u061b\u06d4\u0964\u3001\u3002]+\s+/u;
const countDigits = (text: string): number => (text.match(/\d/gu) ?? []).length;
// "2010-2015, 2 kids": honest parts are taken out, and what is left must be shorter than a phone number.
const phoneNumber = (read: string): boolean =>
  (read.match(LONG_NUMBER) ?? []).some((run) => {
    const rest = run.split(NEXT_THING).filter((part) => !HONEST.some((one) => one.test(part)));
    return rest.reduce((sum, part) => sum + countDigits(part), 0) >= PHONE_DIGITS;
  });

/** What is wrong with a tidy text, or null. An empty text is no bio: `null` in `ProfileUpdate` takes the bio away. */
export function bioProblem(text: string): BioProblem | null {
  if (text.length > MAX_UNITS) return "too_long";
  if (!plainCharacters(text)) return "characters";
  const read = asRead(text);
  if (ADDRESS.test(read) || SITE.test(read) || SITE_IN_SMALL_LETTERS.test(read) || phoneNumber(read)) return "contact";
  return bioLength(text) > BIO_MAX_LENGTH ? "too_long" : null;
}

/** A bio as it is written: the rules of today. */
export const Bio = z
  .string()
  .min(1)
  .max(MAX_UNITS, { abort: true })
  .refine((text) => tidyBio(text) === text, "must be tidy: one line, single spaces, none at the ends, NFC, no unseen signs")
  .refine((text) => bioProblem(text) === null, "must be short and plain, without a link, an address or a phone number");
export type Bio = z.infer<typeof Bio>;

/** A bio as it is read: whatever rule it was stored under. */
export const StoredBio = z.string().min(1).max(MAX_UNITS);
export type StoredBio = z.infer<typeof StoredBio>;
