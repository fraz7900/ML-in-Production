import { describe, expect, it } from "vitest";

import { BIO_MAX_LENGTH, Bio, bioLength, bioProblem, tidyBio } from "./bio.js";

describe("the bio (T-055)", () => {
  it.each([
    "Gardener, cricket fan, slowly learning Urdu.",
    "I grew up on radio songs.Learning English for work.",
    "Born 1990, moved in 2010. 2 cats, 1 dog",
    "24/7 chai. Mum of 3, nurse for 12 years",
    "میں اردو بولتا ہوں اور چائے پسند ہے۔",
    "مُحَمَّد کے گانے، ۱۹۹۰ سے",
    "می‌خواهم فارسی یاد بگیرم",
    "मुझे पुराने गाने पसंद हैं",
    "Family first 👨‍👩‍👧 and football ⚽️",
    "Reads: sci-fi (old), poems - and maps",
    "I come in peace. Me too. Us all.",
  ])("takes %j", (text) => {
    expect(bioProblem(text)).toBeNull();
    expect(Bio.parse(text)).toBe(text);
  });

  it.each([
    "write to ali@example.org", "insta: @chai_lover", "ali＠example", "https://example.org", "see www.example",
    "my page: example.com", "example . com", "EXAMPLE.PK!", "t.me/chai", "call 0300 1234567", "+92 (300) 123-45-67",
    "0300.123.4567", "۰۳۰۰۱۲۳۴۵۶۷", "٠٣٠٠ ١٢٣ ٤٥٦٧", "०३००१२३४५६७", "０３００１２３４５６７", "①②③④⑤⑥⑦", "03\u200d001234567",
  ])("refuses %j, a way to reach the person", (text) => {
    expect(bioProblem(text)).toBe("contact");
    expect(Bio.safeParse(text).success).toBe(false);
  });

  it.each([
    ["a direction sign", "nice \u202egnp"], ["an isolate", "a\u2066b"], ["no width", "a\u200bb"], ["a soft hyphen", "a\u00adb"],
    ["a control character", "a\u0007b"], ["an escape", "a\u001b[31mb"], ["private use", "a\ue000b"], ["half a pair", "a\ud83d"],
    ["a tag", "a\u{e0041}b"], ["a pile of marks", `a${"\u0301\u0302\u0303\u0304\u0305\u0306"}`], ["only joiners", "\u200d"],
    ["an empty letter", "\u3164"],
  ])("refuses %s", (_name, text) => {
    expect(bioProblem(text)).toBe("characters");
    expect(Bio.safeParse(text).success).toBe(false);
  });

  it("is one tidy line, and tidying twice changes nothing", () => {
    const tidy = tidyBio("  Cafe\u0301 \n\n and\t\u00a0tea \u3000 ");
    expect(tidy).toBe("Café and tea");
    expect(tidyBio(tidy)).toBe(tidy);
    for (const text of [" a", "a ", "a  b", "a\nb", "a\u00a0b", "Cafe\u0301", ""]) expect(Bio.safeParse(text).success, JSON.stringify(text)).toBe(false);
  });

  it("counts letters, not halves of an emoji", () => {
    expect(bioLength("⚽😀")).toBe(2);
    const full = "😀".repeat(BIO_MAX_LENGTH);
    expect(Bio.parse(full)).toBe(full);
    expect(bioProblem(`${full}a`)).toBe("too_long");
    expect(Bio.safeParse("a".repeat(BIO_MAX_LENGTH + 1)).success).toBe(false);
  });

  it("answers at once, whatever is sent", () => {
    const started = performance.now();
    for (const piece of ["1 ", "a.", " .", "-", "\u0301", "(", "1-", "a . c"]) bioProblem(piece.repeat(20_000));
    expect(performance.now() - started).toBeLessThan(500);
  });
});
