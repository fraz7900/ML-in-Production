import { describe, expect, it } from "vitest";

import { BIO_MAX_LENGTH, Bio, StoredBio, bioLength, bioProblem, tidyBio } from "./bio.js";

const keycaps = (digits: string) => Array.from(digits, (digit) => `${digit}\ufe0f\u20e3`).join("");
const between = (digits: string, sign: string) => Array.from(digits).join(sign);
const inScript = (digits: string, zero: number) => Array.from(digits, (digit) => String.fromCodePoint(zero + Number(digit))).join("");

describe("the bio (T-055)", () => {
  it.each([
    "Gardener, cricket fan, slowly learning Urdu.",
    "I grew up on radio songs.Learning English for work.",
    "I love music.In my free time I cook. Two kids.Us four like tea.Me too",
    "Born 1990, moved in 2010. 2 cats, 1 dog",
    "Teacher 2010-2015, 2016/2020, now a nurse", "1999, 2004, 2011: three good years", "Born 12.05.1990", "Since 2015-06-01",
    "Teacher 2010-2015, 2 kids", "Born 12.05.1990, 3 kids", "Born 12/25/1990. 2 sisters, 1 brother", "۱۹۹۰، ۲۰۱۰، ۲ بچے",
    "2 🐱 3 🐶 1990 🎂 10 🏏", "Loves tea and/or coffee", "Shop open 18.00-22.00", "1 000 000 steps so far", "tea @ 5 pm", "24/7 chai. Mum of 3, nurse for 12 years",
    "میں اردو بولتا ہوں اور چائے پسند ہے۔", "مُحَمَّد کے گانے، ۱۹۹۰ سے", "استاد ۲۰۱۰-۲۰۱۵", "می‌خواهم فارسی یاد بگیرم",
    "मुझे पुराने गाने पसंद हैं", "ਮੈਨੂੰ ਪੁਰਾਣੇ ਗੀਤ ਪਸੰਦ ਹਨ", "আমি গান ভালোবাসি", "எனக்கு பாட்டு பிடிக்கும்", "ฉันชอบเพลงเก่า", "မြန်မာစာ ဖတ်တတ်တယ်",
    "我喜欢老歌。也喜欢茶", "Family first 👨‍👩‍👧 and football ⚽️ ❤️‍🔥", "Reads: sci-fi (old), poems - and maps", "I come in peace. Me too. Us all.",
  ])("takes %j", (text) => {
    expect(bioProblem(text)).toBeNull();
    expect(Bio.parse(text)).toBe(text);
  });

  it.each([
    "write to ali@example.org", "insta: @chai_lover", "ali＠example", "https://example.org", "see www.example",
    "my page: example.com", "example . com", "EXAMPLE.PK!", "t.me/chai", "linktr.ee/chai", "café.com", "чай.com", "چائے.com", "example。com",
    "my.page", "chai.bio", "exam\ufe0fple.co\ufe0fm",
    "call 0300 1234567", "+92 (300) 123-45-67", "0300.123.4567", "0300,123,4567", "0300:123:4567", "0300·123·4567", "0300\u2212123\u22124567",
    "0300*123*4567", "0300|123|4567", "0300~123~4567", "0300, 123, 4567", "۰۳۰۰، ۱۲۳، ۴۵۶۷", "٠٣٠٠،١٢٣،٤٥٦٧", "0300 _ 123 _ 4567",
    "0$3$0$0$1$2$3$4", "99.99.1999", "03.051990", "45.70-99.88", "2010-2015, 0300 1234", "youtu.be/abc", "chai.fr", "ABOUT.ME/CHAI", "chai.es",
    "0300 1990 2010","2010-2015 1234567", "1990 2010 300",
    "０３００１２３４５６７", "①②③④⑤⑥⑦", between("03001234567", "\u200d"), between("03001234567", "\ufe0f"), between("03001234567", "\u0301"),
    keycaps("03001234567"),
  ])("refuses %j, a way to reach the person", (text) => {
    expect(bioProblem(text)).toBe("contact");
    expect(Bio.safeParse(text).success).toBe(false);
  });

  it("reads the digits of every script", () => {
    const zeros: number[] = [];
    for (let code = 0; code <= 0xffff; code += 1) {
      if (/^\p{Nd}$/u.test(String.fromCodePoint(code)) && String.fromCodePoint(code).normalize("NFKC") === String.fromCodePoint(code)) {
        if (!zeros.some((zero) => code > zero && code < zero + 10)) zeros.push(code);
      }
    }
    expect(zeros.length).toBeGreaterThan(30);
    for (const zero of zeros) {
      expect(bioProblem(inScript("03001234567", zero)), zero.toString(16)).toBe("contact");
      expect(bioProblem(inScript("1999", zero)), zero.toString(16)).toBeNull();
      expect(bioProblem(`${inScript("2010", zero)}-${inScript("2015", zero)}`), zero.toString(16)).toBeNull();
    }
  });

  it.each([
    ["a control character", "a\u0007b"], ["an escape", "a\u001b[31mb"], ["private use", "a\ue000b"], ["half a pair", "a\ud83d"],
    ["a tag", "a\u{e0041}b"], ["a pile of marks", `a${"\u0301\u0302\u0303\u0304\u0305\u0306"}`],
    ["a pile with joiners in it", `a${"\u0301\u200d\u0302\u0303\ufe0f\u0304\u0305"}`], ["a pile in Thai", `\u0e01${"\u0e49".repeat(6)}`],
    ["variation signs in a row", "a\ufe0f\ufe0f"], ["two joiners", "a\u200d\u200db"], ["only joiners", "\u200d"], ["only a variation sign", "\ufe0f"],
    ["an empty letter", "a\u3164"], ["an empty note", "a\u{1d159}"], ["a picture that is missing", "a\ufffd"],
  ])("refuses %s", (_name, text) => {
    expect(bioProblem(text)).toBe("characters");
    expect(Bio.safeParse(text).success).toBe(false);
  });

  it("is one tidy line without the unseen signs of copied text, and tidying twice changes nothing", () => {
    const tidy = tidyBio("  \u200fCafe\u200b\u0301 \n\n and\t\u00a0te\u00ada \u202enow\u202c \u3000 ");
    expect(tidy).toBe("Café and tea now");
    expect(tidyBio(tidy)).toBe(tidy);
    for (const text of [" a", "a ", "a  b", "a\nb", "a\u00a0b", "Cafe\u0301", "a\u200bb", "a\u202eb", ""]) {
      expect(Bio.safeParse(text).success, JSON.stringify(text)).toBe(false);
    }
  });

  it("counts letters, not halves of an emoji", () => {
    expect(bioLength("⚽😀")).toBe(2);
    const full = "😀".repeat(BIO_MAX_LENGTH);
    expect(Bio.parse(full)).toBe(full);
    expect(bioProblem(`${full}a`)).toBe("too_long");
    expect(Bio.safeParse("a".repeat(BIO_MAX_LENGTH + 1)).success).toBe(false);
  });

  it("is read under any earlier rule, and never without a bound", () => {
    for (const text of ["example.com", " a  b ", "0300 1234567", "a".repeat(BIO_MAX_LENGTH * 2)]) expect(StoredBio.parse(text)).toBe(text);
    for (const text of ["", "a".repeat(BIO_MAX_LENGTH * 2 + 1)]) expect(StoredBio.safeParse(text).success).toBe(false);
  });

  it("answers at once, whatever is sent", () => {
    const started = performance.now();
    for (const piece of ["1 ", "a.", " .", "-", "\u0301", "(", "1-", "a . c", "\ufdfa", "2010-", "1 000"]) {
      bioProblem(piece.repeat(100_000));
      for (let length = 1; length * piece.length <= BIO_MAX_LENGTH * 2; length += 7) bioProblem(piece.repeat(length));
    }
    expect(performance.now() - started).toBeLessThan(500);
  });
});
