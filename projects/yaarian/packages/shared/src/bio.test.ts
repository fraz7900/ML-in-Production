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
    "B.Com student from Lahore", "B. Com student", "B.Sc/M.Sc in physics", "B.Ed/M.Ed teacher", "M.Phil/PhD student", "F.Sc/I.Com, then M.Com",
    "Dr.Khan/teacher", "I love tea.Coffee/chai", "I speak Eng.Urdu/Hindi", "She/her.They/them", "میں استاد ہوں.کتابیں/فلمیں", "मैं शिक्षक हूँ.किताबें/फ़िल्में",
    "Batch 2019-23, 3 kids", "Session 2020-24, 1 brother", "2019-23, 2023-25", "بیچ ۲۰۱۹-۲۳، ۳ بچے", "Work 9-5, 24/7, 365 days", "Free 9-5, 10-12, 6-9",
    "Born 12.05.90, 3 kids", "1,500,000 steps", "1000000 steps", "Up at 10:30, asleep at 22:15:30", "Loves: tea, code:: and cafe::bar", "Tech. AI fan. UK based",
    "Level 1.2.3 of my game", "Rs 500 ₨ for tea, 2 cats", "I live for music.It helps. I love tea.Be kind",
    "Rs 10,000, 20,000, 50,000", "Ran 5,000, 10,000, 21,000 m", "1,00,00,000 dreams", "1 500 000 steps", "1.500.000 steps", "10,00,500 rupees",
    "Open 10:00-13:00, 15:00-19:00", "Open 10:15-13:45, 15:15-19:45", "Open 08.30-12.30, 13.30-17.30", "Open 10:12-13:47, 2 cats",
    "Teacher 2010-2015, 9-5, 24/7, 365 days", "Psalm 119:105, 2 kids", "2019–23, 3 kids",
    "I.Com, then B. Com, D.Com", "24/7, 3650 days", "Room 5:: tea", "1,250,000 steps", "١٬٥٠٠٬٠٠٠ خطوة", "۱،۵۰۰،۰۰۰ قدم", "1,000,000,000 stars",
    "Free 09-17, 20-22, 7 days", "Tennis 6-4, 6-7", "9-5, 5-9, 24/7", "I study B.Sc.IT", "B.Tech.IT, B.COM", "B.Pharm student, M.Arch, D.Litt", "1990 ★ 2010 ★ 2020",
    "Eat.Sleep.Live", "Love.Laugh.Live!", "Family.Friends.Me", "Dad::2 kids", "10,00,000 steps", "۱۰،۰۰،۰۰۰ قدم", "١٬٠٠٠٬٠٠٠ خطوة", "12,500,000 steps", "1250000 steps",
    "Quran 2:255-257", "Surah 55:13, 94:5", "Psalm 23:1-4, 91:1-2", "Level 1.2.3.4.5", "Level 300.1.2.3", "2019/23, 3 kids", "12.05/90 is not a date",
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
    "192.0.2.1", "192.0.2.1/chat", "at 192.0.2.1, ask me", "192。0。2。1", "١٩٢.٠.٢.١", "2001:db8::1", "2001:DB8::1", "ip:2001:db8::1:", "fe80::1%eth0",
    "2001:db8:0:0:0:0:2:1", "2001:db8::", "test@[192.0.2.1]", "test@[IPv6:2001:db8::1]", "test@[example]",
    "0300₨123₨4567", "0300﷼123﷼4567", "0300●123●4567", "0300★123★4567", "0300│123│4567",
    "chai. com", "Chai. Com", "chai. org", "chai.it", "chai.be", "chai.fm", "see chai.fm now", "Chai.Me", "CHAI.IN", "Find me: Chai.Club!", "Chai.Me/ abc", "youtu.be/ abc",
    "chai.art/_abc", "chai.art/#abc", "chai.art/?abc", "x.com/name", "m.me/name", "b.com", "B.Sc.com", "chai.art/M.Sc", "@B.Com",
    "2019-23 0300 1234", "03-00, 12-34, 567", "923,001,234,567", "5,551,234",
    "0-3, 0-0, 1-2, 3-4, 5-6, 7-8", "0300 12, 3-4, 5-6, 7-8", "0300, 12-3, 4-5, 6-7", "+92, 3-0, 0-1, 2-3, 4-5, 6-7", "۰-۳، ۰-۰، ۱-۲، ۳-۴، ۵-۶، ۷-۸",
    "0-3. 0-0. 1-2. 3-4. 5-6. 7", "03.01.23, 4.5.67", "2:125-55, 51:23, 4", "12.05/90, 34",
    "ip.192.0.2.1", "Server.192.0.2.1", "my ip…192.0.2.1", "249.200.10.99", "2001:db8::1:port", "ip::2001:db8::1", "a1b2:c:d:e:f:a:b:c", "2001:a:b:c:d:e::f",
    "m.Me/name", "M.Me/name", "m.mE/name", "Forms.Gle/test", "Goo.Gl/test", "Bit.Do/test", "9870000000", "9990000000", "030 000 000 000", "300 010 0000",
    "03:00-12:34, 567", "03:12-12:30, 567", "3001234500", "999:12, 34", "2:300-999", "12,34,567", "2019.23, 3 kids", "12/05.1990, 0300 12",
    ".192.0.2.1", "ip:my:2001:db8::1", "2001:db8::1:port:ip", "200.1.1.2", "my.B.Com", "chaiB.Com", "B.Com.me", "CHAI. COM", "0300☆123☆4567",
    "chai.mx", "Chai.Id", "chai. net", "CHAI.ART/ABC", "chai.art/~abc", "chai.art/M.Com/abc",
  ])("refuses %j, a way to reach the person", (text) => {
    expect(bioProblem(text)).toBe("contact");
    expect(Bio.safeParse(text).success).toBe(false);
  });

  it("refuses a mobile number in pairs that look like hours, whatever its digits (F-T-055-231)", () => {
    for (let one = 0; one < 2000; one += 1) {
      const digits = `03${String((one * 499_979) % 1_000_000_000).padStart(9, "0")}`;
      const pairs = `${(digits.slice(0, 10).match(/../gu) ?? []).map((two) => between(two, "-")).join(", ")}, ${digits[10]}`;
      expect(bioProblem(pairs), pairs).toBe("contact");
    }
  });

  it("reads the digits of every script", () => {
    const zeros: number[] = [];
    for (let code = 0; code <= 0x1ffff; code += 1) {
      if (/^\p{Nd}$/u.test(String.fromCodePoint(code)) && String.fromCodePoint(code).normalize("NFKC") === String.fromCodePoint(code)) {
        if (!zeros.some((zero) => code > zero && code < zero + 10)) zeros.push(code);
      }
    }
    expect(zeros.length).toBeGreaterThan(60);
    expect(zeros).toContain(0x116da); // the second of two rows that touch (F-T-055-143)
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

  it("answers at once for words between colons (F-T-055-247)", () => {
    const started = performance.now();
    for (const words of [2, 16, 20, 22]) bioProblem(`1${":gg".repeat(words)}:1`);
    expect(performance.now() - started).toBeLessThan(20);
  });

  it("answers at once, whatever is sent", () => {
    const started = performance.now();
    for (const piece of ["1 ", "a.", " .", "-", "\u0301", "(", "1-", "a . c", "\ufdfa", "2010-", "1 000", "1:", "::", "1.1.", "B.Sc/", "a. ", "gg:", ":g1", "1:gg:", "a.me", "1,000, "]) {
      bioProblem(piece.repeat(100_000));
      for (let length = 1; length * piece.length <= BIO_MAX_LENGTH * 2; length += 7) bioProblem(piece.repeat(length));
    }
    expect(performance.now() - started).toBeLessThan(500);
  });
});
