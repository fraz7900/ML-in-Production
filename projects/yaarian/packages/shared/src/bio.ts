/**
 * The bio (T-055): a few words of a person about themselves, on the profile card, for everybody who sees that card.
 *
 * It is the only free text that strangers read before a friendship, so it is one short, plain line. The rules below stop
 * the ways of reaching a person outside the app that are written openly: links, addresses, long numbers, in any script and
 * with signs between them. They do NOT stop what is hinted at or spelled out: a name in another app ("insta ..."), "WhatsApp
 * me", an address or a number in words, a number with pictures between its digits, look-alike letters, rare web endings,
 * three words with points at the end ("Insta.Chai.Me", like "Eat.Sleep.Live"), a bio that claims to speak for us. Nor every
 * phone number that somebody cuts up with care: years, full dates and round hours do not count, and about one mobile number in
 * five holds such digits by itself; any number under ten digits can be written as hours or verses. For those there are
 * reports: a report from the profile brings the bio to staff, who can empty it. The price of the rules: a few honest texts
 * are refused, too ("Free 10-12, 14-16, 18-20", "Version 1.2.3.4").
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
/** The digits of one script stand in a row from 0 to 9. Rows may touch (U+116D0 and U+116DA); the first begins with a 0. */
function plainDigit(letter: string): string {
  const code = letter.codePointAt(0)!;
  let before = 0;
  while (DIGIT.test(String.fromCodePoint(code - before - 1))) before += 1;
  return String(before % 10);
}

/**
 * The text as an eye reads it: wide, ringed and accented letters plain, no marks (an emoji digit is a digit and marks).
 * Every currency sign becomes one and the same before NFKD makes letters of some of them (the rupee sign: "Rs").
 */
const asRead = (text: string): string =>
  text.replace(/\p{Sc}/gu, "$").normalize("NFKD").replace(/[\p{M}\u200c\u200d]/gu, "").replace(/\p{Nd}/gu, plainDigit);

// "tea @ 5 pm" is no address: the sign counts only right before a letter or digit, also with a bracket between them.
const ADDRESS = /@\[?[\p{L}\p{N}_]|:\/\/|\bwww\b/iu;
const OCTET = "(?:25[0-5]|2[0-4]\\d|1?\\d?\\d)";
/** 192.0.2.1, also behind a word and a point ("ip.192.0.2.1"), but not four numbers of a longer row (1.2.3.4.5). */
const IP_V4 = new RegExp(`(?:^|[^\\d.\\u3002]|(?:^|\\D)[.\\u3002])${OCTET}(?:[.\\u3002]${OCTET}){3}(?!\\d|[.\\u3002]\\d)`, "u");
const HEX_GROUP = /^[\da-f]{1,4}$/iu;
/**
 * 2001:db8::1, in full or with "::" for the zeros, also between words ("ip:", ":port"). A time (10:30:15) has too few
 * groups. The first group of every public address has a digit; "Dad::2 kids" has none there.
 */
function ipV6(word: string): boolean {
  const parts = word.split(":");
  const noGroup = (part: string | undefined): boolean => part !== undefined && part !== "" && !HEX_GROUP.test(part);
  let from = 0;
  let to = parts.length;
  while (from < to && noGroup(parts[from])) from += 1;
  while (to > from && noGroup(parts[to - 1])) to -= 1;
  // One colon between a word and the address ("ip::2001:...") leaves an empty part; two of them are zeros.
  if (parts[from] === "" && parts[from + 1] !== "") from += 1;
  if (parts[to - 1] === "" && parts[to - 2] !== "") to -= 1;
  const address = parts.slice(from, to);
  const groups = address.filter((part) => part !== "");
  if (!/\d/u.test(groups[0] ?? "") || groups.some(noGroup)) return false;
  return groups.length === address.length ? groups.length === 8 : groups.length >= 2;
}
const ipAddress = (read: string): boolean => IP_V4.test(read) || read.split(/[^\p{L}\p{N}:]+/u).some(ipV6);

// One degree looks like a site ("B.Com", "M. Com", "I.Com"), so it counts as one plain letter. "b.com" and "B.Com.me" are none.
const DEGREE = /(^|[^\p{L}\p{N}.\u3002])[BDIM]\.\s?(?:Com|COM)(?![\p{L}\p{N}]|[.\u3002][\p{L}\p{N}])/gu;
const WORDS = "in|me|us|de|ca|es|se|ch|br|au|pl|tr|fm|mx|online|chat|link|site|page|bio|club|live|shop|store|blog|world";
// People forget the space after a full stop ("music.In my free time"), so not every "word.word" is a site.
const SITES = [
  // Endings that are no English word: in any letters, also with spaces round the point if one stands before it ("example . com").
  /[\p{L}\p{N}](?:[.\u3002]|\s[.\u3002]\s?)(?:com|net|org|info|biz|app|dev|io|co|tv|gg|ly|xyz|ee|ai|pk|uk|ru|ir|sa|ae|gov|edu|fr|nl|eu|jp|cn|nz|bd|lk|np|qa|kw)(?![\p{L}\p{N}])|(?:^|[^\p{L}\p{N}])[tm]\.me(?![\p{L}\p{N}])/iu,
  // With a space only behind the point: just the three that begin no sentence ("Tech. AI fan. UK based" is honest).
  /[\p{L}\p{N}][.\u3002]\s(?:[Cc]om|COM|net|org)(?![\p{L}\p{N}])/u,
  // Any ending with something behind a stroke ("youtu.be/abc"), but not a word that begins a sentence ("tea.Coffee/chai").
  /[\p{L}\p{N}]\.(?:[a-z]{2,}|[A-Z]{2,})\/[\p{L}\p{N}@_#?~]/u,
  // Endings that are an English word, or look like one: in small letters, right behind the point ...
  new RegExp(`[\\p{L}\\p{N}]{2}[.\\u3002](?:${WORDS})(?![\\p{L}\\p{N}])`, "u"),
  // ... and in any letters where a stroke follows, with the endings of the services that make short links ...
  new RegExp(`[\\p{L}\\p{N}]{2}[.\\u3002](?:${WORDS}|it|be|id|gle|gl|do|cc|im)\\/`, "iu"),
  // ... or the text ends: phones write "Chai.Me", and no sentence is one word. "Eat.Sleep.Live" has a point before that, too.
  new RegExp(`(?:^|[^\\p{L}\\p{N}.\\u3002])[\\p{L}\\p{N}]{2,}[.\\u3002](?:${WORDS}|it|be|id)[^\\p{L}\\p{N}]*$`, "iu"),
];

// Any sign may stand between the digits of a number: spaces, stops, commas of every script, stars, strokes, currency signs,
// drawn lines, dots and boxes. Not pictures, because "2 cats, 3 dogs" is written with emoji too.
const LONG_NUMBER = new RegExp(
  `\\d(?:[\\s\\p{P}\\p{Sm}\\p{Sc}\\p{Sk}\\u2500-\\u25ff\\u2605\\u2606]*\\d){${PHONE_DIGITS - 1},}`, "gu");
// What people write about themselves with many digits. First what no phone number looks like: years, a session ("2019-23"),
// dates with a full year, hours with round minutes, whole thousands with commas ("Rs 10,000, 20,000").
const DASH = "[\\-\\u2010-\\u2015]";
const COMMA = "[,\\u060c\\u066c]";
const YEAR = "(?:19|20)\\d\\d";
const DAY = "(?:0?[1-9]|[12]\\d|3[01])";
const MONTH = "(?:0?[1-9]|1[0-2])";
const FULL_HOUR = "(?:[01]?\\d|2[0-4])";
const ROUND_HOUR = `${FULL_HOUR}[.:][0-5][05]`;
const HOUR = `${FULL_HOUR}[.:][0-5]\\d`;
const whole = (forms: string[]): RegExp[] => forms.map((one) => new RegExp(`^${one}$`, "u"));
const HONEST = whole([
  `${YEAR}(?:\\D{1,3}${YEAR})*`,
  `${YEAR}(?:/|${DASH})\\d\\d`,
  `${DAY}([./\\-])${MONTH}\\1${YEAR}`,
  `${MONTH}([./\\-])${DAY}\\1${YEAR}`,
  `${YEAR}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\\d|3[01])`,
  `${ROUND_HOUR}\\s?${DASH}\\s?${ROUND_HOUR}`,
  `[1-9]\\d{0,2}(?:${COMMA}000)+`,
]);
// Then what a phone number can be cut into, a few digits at a time: hours, a date with a short year, a verse ("2:255-257"),
// round numbers in thousands or lakhs. They are honest too, but only while all of them together are shorter than a mobile
// number.
const VERSE = "(?:[12]\\d\\d|[1-9]\\d?)";
const HONEST_IF_FEW = whole([
  `${HOUR}\\s?${DASH}\\s?${HOUR}`,
  `${FULL_HOUR}\\s?${DASH}\\s?${FULL_HOUR}`,
  "24/7",
  `${DAY}([./])${MONTH}\\1\\d\\d`,
  `(?:1[0-5]\\d|[1-9]\\d?):${VERSE}(?:${DASH}${VERSE})?`,
  "[1-9]\\d{0,2}(?:[\\s.]000)+",
  "[1-9]\\d?([\\s.,\\u060c\\u066c])\\d\\d0\\1(?:000)",
  `[1-9]\\d?(?:${COMMA}\\d\\d){1,2}${COMMA}\\d00`,
  "[1-9]\\d{0,2}0{4,6}",
]);
/** A mobile number without its first 0 or country code: so many digits in short honest things are one too many. */
const MOBILE_DIGITS = 10;
/** Between the things of a list or sentence: a sign that ends or parts something, and a space after it. */
const NEXT_THING = /[,;:.!?()\u060c\u061b\u06d4\u0964\u3001\u3002]+\s+/u;
const countDigits = (parts: string[]): number => parts.join("").replace(/\D/gu, "").length;
// "2010-2015, 2 kids": honest parts are taken out, and what is left must be shorter than a phone number.
const phoneNumber = (read: string): boolean =>
  (read.match(LONG_NUMBER) ?? []).some((run) => {
    const doubtful = run.split(NEXT_THING).filter((part) => !HONEST.some((one) => one.test(part)));
    const rest = doubtful.filter((part) => !HONEST_IF_FEW.some((one) => one.test(part)));
    // One honest thing alone may be long ("1,000,000,000").
    return countDigits(rest) >= PHONE_DIGITS || (doubtful.length > 1 && countDigits(doubtful) >= MOBILE_DIGITS);
  });

/** What is wrong with a tidy text, or null. An empty text is no bio: `null` in `ProfileUpdate` takes the bio away. */
export function bioProblem(text: string): BioProblem | null {
  if (text.length > MAX_UNITS) return "too_long";
  if (!plainCharacters(text)) return "characters";
  const read = asRead(text);
  const withoutDegrees = read.replace(DEGREE, "$1x");
  if (ADDRESS.test(read) || SITES.some((site) => site.test(withoutDegrees)) || ipAddress(read) || phoneNumber(read)) return "contact";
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
