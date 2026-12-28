import { describe, expect, it } from "vitest";
import { MARK, MIN_WIDTH, NO_TEXT, columnsOf, framed } from "./clean-text.js";

const body = (text: string, width = 80): string[] =>
  framed(text, width).map((line) => line.slice(MARK.length));

describe("framed", () => {
  it("marks every line, also one that imitates the command", () => {
    expect(framed(`no open reports\n${NO_TEXT}`, 40)).toEqual([
      "\u2502 no open reports",
      `\u2502 ${NO_TEXT}`,
    ]);
  });

  it("says in an unmarked line that there is no text", () => {
    for (const text of [null, undefined, "", "\u0000\u001b\u0007", "\n\r\n"]) {
      expect(framed(text, 40)).toEqual([NO_TEXT]);
    }
  });

  it("removes control characters themselves and turns a tab into a space", () => {
    expect(body("a\u001b[2Jb\u0007\u0008c\td\u007f\u009be\u000b\u000c")).toEqual(["a[2Jbc de"]);
  });

  it("begins a marked line at every kind of line break", () => {
    expect(body("a\nb\r\nc\rd\u0085e\u2028f\u2029g")).toEqual([..."abcdefg"]);
  });

  it("keeps two empty lines and counts more of them", () => {
    expect(body("a\n\n\nb")).toEqual(["a", "", "", "b"]);
    expect(body("a\n\n\n\nb")).toEqual(["a", "(3 empty lines)", "b"]);
    expect(body("a\n\n\n\n\n")).toEqual(["a", "(5 empty lines)"]);
  });

  it("shows signs that turn the direction or hide something", () => {
    const codes = [
      0x61c, 0x200e, 0x200f, 0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068,
      0x2069, 0x200b, 0x2060, 0x2061, 0x2062, 0x2063, 0x2064, 0xfeff, 0xad, 0xe0000, 0xe0041,
      0xe007f, 0x180e, 0x3164, 0x34f,
    ];
    for (const code of codes) {
      const hex = code.toString(16).toUpperCase().padStart(4, "0");
      expect(body(`a${String.fromCodePoint(code)}b`)).toEqual([`a<U+${hex}>b`]);
    }
  });

  it("shows lone halves, also two that a removed control kept apart", () => {
    expect(body("\ud83d x \ude00")).toEqual(["<U+D83D> x <U+DE00>"]);
    expect(body("\ud83d\u0000\ude00")).toEqual(["<U+D83D><U+DE00>"]);
  });

  it("keeps Urdu with joiners, a family emoji and unnormalised letters", () => {
    const urdu =
      "\u0645\u06cc\u06ba \u0622\u067e \u06a9\u06d2 \u0633\u0627\u062a\u06be " +
      "\u0628\u0627\u062a \u06a9\u0631\u0646\u0627 \u0686\u0627\u06c1\u062a\u0627 " +
      "\u06c1\u0648\u06ba\u06d4 \u0646\u06cc\u200c\u062f\u0644 \u0644\u200d";
    const family = "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}\u200d\u{1f466}";
    for (const text of [urdu, family, "e\u0301 \u00e9 \ufb01"]) {
      expect(body(text)).toEqual([text]);
    }
  });

  it("keeps visible Urdu format signs and the emoji variation selectors", () => {
    for (const text of ["\u0600\u06f1", "\u06dd\u06f1", "\u2764\ufe0f", "\u2764\ufe0e"]) {
      expect(body(text)).toEqual([text]);
    }
  });

  it("keeps 8 combining signs on a letter and counts the rest", () => {
    const eight = "a" + "\u0301".repeat(8);
    expect(body(eight)).toEqual([eight]);
    expect(body(eight + "\u0301\u0301b")).toEqual([`${eight}<+2 marks>b`]);
    expect(body(eight + "\u200d\u0301")).toEqual([`${eight}\u200d<+1 marks>`]);
  });

  it("breaks long lines by columns", () => {
    const room = MIN_WIDTH - MARK.length;
    expect(body("x".repeat(room + 1), MIN_WIDTH)).toEqual(["x".repeat(room), "x"]);
    for (const wide of ["\u4e00", "\u{1f600}"]) {
      expect(body(wide.repeat(12), MIN_WIDTH)).toEqual([wide.repeat(11), wide]);
    }
    // The heart is counted two and its selector one more: too much, on purpose.
    const heart = "\u2764\ufe0f";
    expect(body(heart.repeat(8), MIN_WIDTH)).toEqual([heart.repeat(7), heart]);
  });

  it("never breaks inside a pair, a letter with its signs or a joined emoji", () => {
    const lead = "x".repeat(MIN_WIDTH - MARK.length - 1);
    const family = "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}";
    for (const whole of ["\u{1f600}", "\u0915\u093f", family]) {
      expect(body(lead + whole, MIN_WIDTH)).toEqual([lead, whole]);
    }
  });

  it("cuts a letter wider than a line, between signs and never inside a pair", () => {
    const long = "\u1100".repeat(31) + "a" + "\u{1d165}".repeat(8) + "\u200d".repeat(80);
    const lines = body(long, MIN_WIDTH);
    expect(lines.every((line) => [...line.matchAll(/\u1100/g)].length <= 11)).toBe(true);
    expect(lines.every((line) => !/\p{Cs}/u.test(line))).toBe(true);
    expect(lines.join("")).toBe(long);
  });

  it("counts two columns for the first sign of every range that Unicode calls wide", () => {
    // unicodedata.east_asian_width W or F (Unicode 16), ranges joined over unassigned gaps.
    const firsts = `1100 231a 2329 23e9 23f0 23f3 25fd 2614 2630 2648 267f 268a 2693 26a1 26aa 26bd
      26c4 26ce 26d4 26ea 26f2 26f5 26fa 26fd 2705 270a 2728 274c 274e 2753 2757 2795 27b0 27bf
      2b1b 2b50 2b55 2e80 3041 3250 a960 ac00 f900 fe10 fe30 ff01 ffe0 16fe0 1d300 1f004 1f0cf
      1f18e 1f191 1f200 1f32d 1f337 1f37e 1f3a0 1f3cf 1f3e0 1f3f4 1f3f8 1f440 1f442 1f4ff 1f54b
      1f550 1f57a 1f595 1f5a4 1f5fb 1f680 1f6cc 1f6d0 1f6d5 1f6eb 1f6f4 1f7e0 1f90c 1f93c 1f947
      1fa70 20000 232a 2637 268f 4dc0 fe50 17000 1aff0 261d 26f9 270c 270d`;
    for (const hex of firsts.split(/\s+/)) {
      const sign = String.fromCodePoint(Number.parseInt(hex, 16));
      expect(body(sign.repeat(12), MIN_WIDTH), hex).toEqual([sign.repeat(11), sign]);
    }
    for (const sign of ["\ufe50", "\u261d", "\u26f9", "\u270c", "\u270d"]) {
      const faked = framed(sign.repeat(39) + "no open reports", 80);
      expect(faked, sign).toHaveLength(2);
      expect(faked.every((line) => line.startsWith(MARK))).toBe(true);
    }
  });

  it("counts two for every sign from U+2000 up that is not surely narrow", () => {
    // No column, or the emoji selector that brings one.
    const narrow: [number, number][] = [
      [0x200c, 0x200d], [0x2010, 0x2027], [0x2030, 0x205e], [0x20a0, 0x20cf],
      [0x20d0, 0x20f0], [0xfe0e, 0xfe0f], [0xfe20, 0xfe2f],
    ];
    const holes: string[] = [];
    for (let code = 0x2000; code <= 0x10ffff; code += 1) {
      if (narrow.some(([from, to]) => code >= from && code <= to)) continue;
      if (columnsOf(String.fromCodePoint(code)) < 2) holes.push(code.toString(16));
    }
    expect(holes.slice(0, 10)).toEqual([]);
  });

  it("treats a line without any visible sign as empty", () => {
    const unseen = [" ", "\t", "\u00a0", "\u3000", "\u2800", "\u200c", "\u200d", "\ufe0e", "\ufe0f"];
    expect(body(["a", ...unseen, "b"].join("\n"))).toEqual(["a", "(9 empty lines)", "b"]);
    expect(framed(unseen.join(""), 40)).toEqual([NO_TEXT]);
  });

  it("piles joined Hangul vowels and finals, and counts all that is left out", () => {
    for (const jamo of ["\u1161", "\u11ff", "\ud7b0", "\ud7fb"]) {
      const eight = "a" + jamo.repeat(8);
      expect(body(eight + jamo + "\u200d\u200d" + jamo)).toEqual([`${eight}<+4 marks>`]);
    }
    const room = MIN_WIDTH - MARK.length;
    const lines = body("\u1161".repeat(8) + "x".repeat(room), MIN_WIDTH);
    expect(lines.map((line) => [...line].length)).toEqual([room, 8]);
  });

  it("refuses a width that its own lines would not fit", () => {
    for (const width of [MIN_WIDTH - 1, 40.5, Number.NaN, Infinity]) {
      expect(() => framed("a", width)).toThrow(RangeError);
    }
  });

  it("takes the worst kinds in time that grows with their length, not with its square", () => {
    // The long text of each sign: the cheaper the sign, the longer, so that a square would show.
    const worst: [string, number][] = [["a", 20_000], ["\n", 60_000], ["\u0301", 100_000], ["\u200d", 200_000],
      ["\u202e", 1_000], ["\ud800", 1_000], ["\u1100", 200_000], ["\u{1f1f5}", 60_000]];
    const texts = (part: number): string[] => worst.map(([sign, length]) => sign.repeat(length / part / sign.length));
    // The program's own CPU time: waiting for a busy machine does not count. All signs together, for one is too quick.
    const cpu = (shown: string[], rounds: number): number => {
      const before = process.cpuUsage();
      for (let round = 0; round < rounds; round += 1) {
        for (const text of shown) expect(framed(text, 80).length).toBeGreaterThan(0);
      }
      const { user, system } = process.cpuUsage(before);
      return user + system;
    };
    const short = texts(10);
    const long = texts(1);
    cpu(short, 1); // so that compiling is not measured
    const tenShort = cpu(short, 10);
    // A long text is ten times a short one: in step with the length it takes 10 times as long, as a square 100 times.
    expect((10 * cpu(long, 1)) / tenShort).toBeLessThan(20);
  });

  it("holds its statements for 2,000 random strings", () => {
    const kept = [..."aZ9 []\u00e9\u0628\u06c1\u0915\u4e00\uac00", "\u{1f600}", "\u{20000}"];
    const other = [
      ..."\u0000\u0007\u0008\t\n\r\u000b\u001b\u007f\u0085\u009b\u2028\u2029\u202e\u2066",
      ..."\u200b\u200c\u200d\ufeff\u00ad\u0301\u093f\ufe0f\ud83d\ude00\u2502",
      "\r\n",
      "\u{e0041}",
      "\u0301".repeat(12),
    ];
    const pool = [...kept, ...other];
    let seed = 53;
    const next = (below: number): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed % below;
    };
    const isKept = new Set(kept);
    const onlyKept = (text: string): string => [...text].filter((s) => isKept.has(s)).join("");
    // Only a line without any visible sign may go, spaces and all.
    const fromShownLines = (text: string): string =>
      text
        .replaceAll("\t", " ")
        .split(/\r\n|[\n\r\u0085\u2028\u2029]/)
        .filter((line) => !/^(?: |\u200c|\u200d|\ufe0f)*$/.test(line.replace(/\p{Cc}/gu, "")))
        .map(onlyKept)
        .join("");
    const column = (sign: string): number => {
      if (sign === "\ufe0f") return 1;
      if (/[\u4e00\uac00\u{1f600}\u{20000}]/u.test(sign)) return 2;
      return /[\p{Mn}\u200c\u200d]/u.test(sign) ? 0 : 1;
    };

    for (let round = 0; round < 2_000; round += 1) {
      const text = Array.from({ length: next(120) }, () => pool[next(pool.length)]).join("");
      const width = MIN_WIDTH + next(20);
      const lines = framed(text, width);
      if (lines[0] === NO_TEXT) {
        expect(fromShownLines(text)).toBe("");
        continue;
      }
      let given = "";
      for (const line of lines) {
        expect(line.startsWith(MARK)).toBe(true);
        expect(line).not.toMatch(/[\p{Cc}\p{Cs}\u2028\u2029\u202e\u2066]/u);
        expect([...line].reduce((sum, s) => sum + column(s), 0)).toBeLessThanOrEqual(width);
        // What the command wrote in place of signs holds letters of the pool too.
        given += line.slice(MARK.length);
      }
      const written = /<U\+[0-9A-F]+>|<\+\d+ marks>|\(\d+ empty lines\)/g;
      // A shown sign may be broken over two lines, so take them out after joining.
      expect(onlyKept(given.replace(written, ""))).toBe(fromShownLines(text));
    }
  });
});
