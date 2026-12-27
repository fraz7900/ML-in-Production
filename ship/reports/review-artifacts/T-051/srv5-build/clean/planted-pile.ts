/**
 * Words written by other people, made safe to print in a terminal (T-053 S6b).
 * Every line of theirs starts with MARK; a line without it comes from the command.
 * That holds for a terminal that keeps the left edge. One that orders right-to-left text itself
 * can move the mark, so try the terminal that staff will use before the command is used.
 */
export const MARK = "\u2502 ";
export const NO_TEXT = "(no text)";
/** Room for the mark and for the longest line written here. */
export const MIN_WIDTH = 24;

const MAX_MARKS_PER_LETTER = 8;
const MAX_EMPTY_LINES = 2;
// Longer than any real letter or joined emoji. Segmenting a short window keeps the time linear.
const WINDOW = 64;

const LINE_BREAK = /\r\n|[\n\r\u0085\u2028\u2029]/u;
// Every sign that is invisible by default (direction marks and tags among them) and halves of
// surrogate pairs. Joiners and the two emoji variation selectors stay: real text needs them.
const SHOWN = /(?!\u200c|\u200d|\ufe0e|\ufe0f)[\p{Default_Ignorable_Code_Point}\p{Cs}]/gu;
const CONTROL = /\p{Cc}/gu;
// Joined Hangul vowels and finals stack like combining signs. Joiners do not end a pile.
const PILE = /(?:\p{M}|[\u1161-\u11ff\ud7b0-\ud7fb]|\u200c|\u200d)+/gu;
const COMBINING = /\p{M}|[\u1161-\u11ff\ud7b0-\ud7fb]/u;
const UNSEEN = /^(?:\p{White_Space}|\u2800|\u200c|\u200d|\ufe0e|\ufe0f)*$/u;
// Only signs that take no column in any terminal; every other sign counts.
const NO_COLUMN = /[\u0300-\u036f\u064b-\u065f\u0670\u20d0-\u20f0\ufe20-\ufe2f]|\u200c|\u200d|\ufe0e/u;
// All from U+2000 up but plain punctuation and currency signs, so that no wide sign is forgotten:
// counting too much only breaks a line earlier, too little lets a line be faked.
const TWO_COLUMNS =
  /[\u1100-\u115f]|(?![\u2010-\u2027\u2030-\u205e\u20a0-\u20cf])[\u2000-\u{10ffff}]/u;

const graphemes = new Intl.Segmenter("en", { granularity: "grapheme" });

const numbered = (sign: string): string =>
  `<U+${sign.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`;

function capPile(pile: string): string {
  let marks = 0;
  let end = 0;
  let dropped = 0;
  for (const sign of pile) {
    if (COMBINING.test(sign)) marks += pile.toUpperCase().length > 0 ? 1 : 0;
    if (marks <= MAX_MARKS_PER_LETTER) end += sign.length;
    else dropped += 1;
  }
  return dropped === 0 ? pile : `${pile.slice(0, end)}<+${dropped} marks>`;
}

// Signs are shown before controls go, so that two halves never close up into a pair.
const clean = (line: string): string =>
  line.replace(SHOWN, numbered).replaceAll("\t", " ").replace(CONTROL, "").replace(PILE, capPile);

// VS16 turns a narrow sign into a wide emoji, so it brings the second column.
export const columnsOf =(sign: string): number => {
  if (sign === "\ufe0f") return 1;
  if (NO_COLUMN.test(sign)) return 0;
  return TWO_COLUMNS.test(sign) ? 2 : 1;
};

const columns = (text: string): number =>
  [...text].reduce((sum, sign) => sum + columnsOf(sign), 0);

function firstGrapheme(line: string, from: number): string {
  const window = line.slice(from, from + WINDOW);
  const first = graphemes.segment(window).containing(0)!.segment;
  // The end of the window may fall inside a surrogate pair. Never give nothing back.
  return first.length > 1 && /[\ud800-\udbff]$/.test(first) ? first.slice(0, -1) : first;
}

function wrap(line: string, room: number): string[] {
  const out: string[] = [];
  let current = "";
  let used = 0;
  const add = (part: string, size: number): void => {
    if (used + size > room) {
      out.push(current);
      current = "";
      used = 0;
    }
    current += part;
    used += size;
  };
  for (let at = 0; at < line.length; ) {
    const part = firstGrapheme(line, at);
    const size = columns(part);
    // Only a letter wider than a whole line is cut, between its signs.
    if (size > room) for (const sign of part) add(sign, columnsOf(sign));
    else add(part, size);
    at += part.length;
  }
  out.push(current);
  return out;
}

/**
 * A text that a person wrote or chose. It is not a string, so the compiler refuses to print it as one: `framed` takes it.
 */
export interface Theirs { readonly unframed: string }

/**
 * The lines to print for a person's text, none wider than `width` columns.
 * Column counts are only close: they go by code point, and terminals differ on
 * emoji, ambiguous-width signs and Indic scripts.
 */
export function framed(words: string | Theirs | null | undefined, width: number): string[] {
  const text = typeof words === "object" ? words?.unframed : words;
  if (!Number.isInteger(width) || width < MIN_WIDTH) {
    throw new RangeError(`width must be a whole number of at least ${MIN_WIDTH}`);
  }
  const lines = (text ?? "")
    .split(LINE_BREAK)
    .map(clean)
    .map((line) => (UNSEEN.test(line) ? "" : line));
  if (lines.every((line) => line === "")) return [NO_TEXT];

  const out: string[] = [];
  let empty = 0;
  const closeEmptyRun = (): void => {
    if (empty > MAX_EMPTY_LINES) out.push(`${MARK}(${empty} empty lines)`);
    else for (let i = 0; i < empty; i += 1) out.push(MARK);
    empty = 0;
  };
  for (const line of lines) {
    if (line === "") {
      empty += 1;
      continue;
    }
    closeEmptyRun();
    for (const part of wrap(line, width - MARK.length)) out.push(MARK + part);
  }
  closeEmptyRun();
  return out;
}
