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
export declare const BIO_MAX_LENGTH = 160;
export type BioProblem = "too_long" | "characters" | "contact";
export declare function bioLength(text: string): number;
/**
 * One line: unseen signs of copied text go, every run of spaces, tabs and line breaks becomes one space, none at the ends,
 * letters composed (NFC).
 */
export declare function tidyBio(text: string): string;
/** What is wrong with a tidy text, or null. An empty text is no bio: `null` in `ProfileUpdate` takes the bio away. */
export declare function bioProblem(text: string): BioProblem | null;
/** A bio as it is written: the rules of today. */
export declare const Bio: z.ZodString;
export type Bio = z.infer<typeof Bio>;
/** A bio as it is read: whatever rule it was stored under. */
export declare const StoredBio: z.ZodString;
export type StoredBio = z.infer<typeof StoredBio>;
