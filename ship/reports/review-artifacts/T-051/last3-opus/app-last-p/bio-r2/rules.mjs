// Review only: what the bio's rules let through and what they refuse. Run from the root of the folder:
//   node data/t055-opus-r1/rules.mjs
import { Bio, bioLength, bioProblem, tidyBio } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/packages/shared/dist/index.js";

const verdict = (raw) => {
  const text = tidyBio(raw);
  const ok = Bio.safeParse(text).success;
  const problem = text === "" ? "empty" : bioProblem(text);
  const agree = ok === (problem === null) ? "" : "  <<< schema and bioProblem differ";
  return `${problem ?? "TAKEN"}${agree}`;
};
const show = (title, rows) => {
  console.log(`\n## ${title}`);
  for (const [name, raw] of rows) console.log(`${verdict(raw).padEnd(12)} ${name}: ${JSON.stringify(raw)}`);
};
const keycap = (digits) => [...digits].map((d) => `${d}\ufe0f\u20e3`).join("");
const between = (digits, sign) => [...digits].join(sign);

show("a way to reach the person: TAKEN is a hole", [
  ["keycap emoji", `call ${keycap("03001234567")}`],
  ["keycap emoji, spaces", [..."03001234567"].map((d) => `${d}\ufe0f\u20e3`).join(" ")],
  ["keycap without the variation sign", [..."03001234567"].map((d) => `${d}\u20e3`).join("")],
  ["plain digits with an invisible variation sign between (looks like 03001234567)", between("03001234567", "\ufe0f")],
  ["plain digits with invisible U+FE00", between("03001234567", "\ufe00")],
  ["site with an invisible variation sign", "see example.\ufe0fcom"],
  ["www with an invisible sign", "see w\ufe0fww example"],
  ["Mongolian free variation (refused?)", "example.\u180bcom"],
  ["comma", "0300,123,45,67"],
  ["underscore", "0300_1234567"],
  ["asterisk", "0300*1234567"],
  ["middle dot", "0300·123·4567"],
  ["bullet", "0300•1234567"],
  ["pipe", "0300|1234567"],
  ["colon", "0300:123:4567"],
  ["apostrophe", "0300'123'4567"],
  ["equals", "0300=1234567"],
  ["minus sign U+2212", "0300\u2212123\u22124567"],
  ["Arabic full stop", "0300۔123۔4567"],
  ["an emoji between", "0300📞1234567"],
  ["Gurmukhi digits (Punjabi)", "੦੩੦੦੧੨੩੪੫੬੭"],
  ["Gujarati digits", "૦૩૦૦૧૨૩૪૫૬૭"],
  ["Tamil digits", "௦௩௦௦௧௨௩௪௫௬௭"],
  ["Telugu digits", "౦౩౦౦౧౨౩౪౫౬౭"],
  ["Thai digits", "๐๓๐๐๑๒๓๔๕๖๗"],
  ["Myanmar digits", "၀၃၀၀၁၂၃၄၅၆၇"],
  ["NKo digits", "߀߃߀߀߁߂߃߄߅߆߇"],
  ["Chinese digits", "〇三〇〇一二三四五六七"],
  ["mathematical bold digits", "𝟎𝟑𝟎𝟎𝟏𝟐𝟑𝟒𝟓𝟔𝟕"],
  ["dingbat negative circled digits", "❶❷❸❹❺❻❼"],
  ["letters for digits", "o3oo I234567"],
  ["spelled digits", "zero three zero zero one two three four"],
  ["marks on the digits", between("03001234567", "\u0332")],
  ["six digits and a word", "0300 12 and 34567"],
  ["new top-level names .ai", "see example.ai"],
  [".ee (linktr.ee)", "linktr.ee/chai"],
  [".page", "chai.page"],
  [".bio", "chai.bio"],
  [".ru", "chai.ru"],
  [".ir", "chai.ir"],
  [".sa", "chai.sa"],
  [".page.link", "chai.page.link"],
  [".club", "chai.club"],
  [".be (youtu.be)", "youtu.be/abc"],
  [".us with a slash", "chat.us/abc"],
  ["ideographic full stop", "example。com"],
  ["fullwidth full stop", "example．com"],
  ["one dot leader", "example․com"],
  ["middle dot", "example·com"],
  ["example. com", "example. com"],
  ["dot in words", "example dot com"],
  ["(dot)", "example(dot)com"],
  ["Cyrillic o", "example.c\u043em"],
  ["Cyrillic before the point", "\u043f\u0440\u0438\u0432\u0435\u0442.com"],
  ["Arabic before the point", "مثال.com"],
  ["Chinese before the point", "例子.com"],
  ["IDN ending", "مثال.پاکستان"],
  ["accent before the point", "caf\u00e9.com"],
  ["mark on m", "example.com\u0301"],
  ["a handle, word insta", "insta chai_lover"],
  ["a handle, IG:", "IG: chai_lover99"],
  ["a handle, snap", "snap = chai.lover"],
  ["Telegram, word", "telegram chai_lover"],
  ["WhatsApp me", "WhatsApp me, ask for my number"],
  ["at as a word", "chai at gmail dot com"],
  ["at in brackets", "chai(at)gmail"],
  ["a ring for at", "chaiⓐgmail"],
  ["discord with a hash", "chai#1234"],
  ["upside down", "ɯoɔ˙ǝldɯɐxǝ"],
]);

show("honest words: anything but TAKEN is a false alarm", [
  ["full stop without space, In", "I like music.In my free time I cook"],
  ["full stop without space, Me", "I like tea.Me and my cat"],
  ["full stop without space, Us", "Two kids.Us four love hiking"],
  ["full stop without space, Online", "New here.Online most evenings"],
  ["full stop without space, Chat", "Hi there.Chat about films?"],
  ["degree", "B.A.in history"],
  ["degree M.Sc.", "M.Sc.in biology, love poems"],
  ["French", "J'aime le th\u00e9.De temps en temps je cuisine"],
  ["Node.js", "I write Node.js"],
  ["Swift and .NET", "I work with ASP.NET"],
  ["years with a dash", "Lived in Dubai 2010-2015"],
  ["years with en dash", "Lived in Dubai 2010\u20132015"],
  ["years with spaces", "World Cups 1992 2009"],
  ["years with a slash", "Class of 1999/2000"],
  ["Persian years", "دانشگاه ۱۳۷۵-۱۳۸۰"],
  ["date", "Born 12.05.1990"],
  ["date ISO", "Here since 2026-12-01"],
  ["phone-like price", "Rs 1 000 000 dream"],
  ["price with commas", "My first car cost 1,000,000 rupees"],
  ["price", "Tea for $2.50, always"],
  ["24/7", "Awake 24/7"],
  ["24/7/365", "Cricket 24/7/365"],
  ["ages", "Mum of 3 (12, 9 and 4)"],
  ["ages with dashes", "Kids 4-7-9"],
  ["hours", "Free 18:00-22:00"],
  ["hours dots", "Free 18.00-22.00"],
  ["9-5 and 6-9", "Work 9-5, music 6-9"],
  ["score", "Best score 105 (98)"],
  ["counting", "1 2 3 4 5 6 7 is my beat"],
  ["birthday Urdu", "پیدائش ۱۲/۰۵/۱۹۹۰"],
  ["pi", "3.14159265 fan"],
  ["England flag", "Cricket \u{1f3f4}\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}"],
  ["Pakistan flag", "Lahore 🇵🇰 to London 🇬🇧"],
  ["keycap 1", "1️⃣ family 2️⃣ friends 3️⃣ food"],
  ["heart", "❤️ music"],
  ["skin tone, profession", "👩🏽‍🏫 teacher"],
  ["Urdu with zwnj", "کتاب‌ها اور چائے"],
  ["Arabic salam", "السلام عليكم ورحمة الله وبركاته"],
  ["ligature for the prophet", "ﷺ"],
  ["Quranic marks", "بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ"],
  ["Hindi", "मैं हिंदी और अंग्रेज़ी बोलता हूँ"],
  ["Hindi zwj", "क्‍ष"],
  ["Punjabi Gurmukhi", "ਮੈਂ ਪੰਜਾਬੀ ਬੋਲਦਾ ਹਾਂ, ਚਾਹ ਪਸੰਦ ਹੈ"],
  ["Punjabi Shahmukhi", "مینوں چاہ پسند اے"],
  ["Persian", "من چای و کتاب دوست دارم"],
  ["Chinese", "我喜欢喝茶、看电影。周末常做饭"],
  ["Chinese with English", "我会说English,在学Urdu"],
  ["Bengali", "আমি গান ভালোবাসি"],
  ["Tamil", "எனக்கு தேநீர் பிடிக்கும்"],
  ["Vietnamese", "Tôi thích cà phê sữa đá"],
  ["Nastaliq with rlm (an iPhone keyboard can add it)", "میں\u200f English سیکھ رہا ہوں"],
  ["lrm", "I speak اردو\u200e."],
  ["price with at", "tea @ 5 pm"],
  ["heart sign", "<3 tea & books"],
  ["interrobang", "Tea?! Always."],
  ["ellipsis", "Well...in short, tea"],
  ["dots and me", "Tea...me"],
  ["soft hyphen from a copied text", "Lieb\u00adlings\u00adtee"],
  ["zero-width space from a copied text", "tea\u200bbooks"],
]);

show("invisible signs that pass", [
  ["variation signs, a pile of 100", `a${"\ufe0f".repeat(100)}`],
  ["only a variation sign", "\ufe0f"],
  ["U+1D159 null notehead", "a\u{1d159}b"],
  ["U+1D173 begin beam", "a\u{1d173}b"],
  ["U+16FE4 filler", "a\u{16fe4}b"],
  ["U+1BCA0 shorthand", "a\u{1bca0}b"],
  ["unassigned U+0378", "a\u0378b"],
  ["U+2065", "a\u2065b"],
  ["joiner between letters", "exa\u200dmple"],
  ["interlinear annotation", "a\ufff9b"],
]);
show("piles of marks over other lines", [
  ["Thai", `ก${"\u0e47".repeat(80)}`],
  ["Devanagari", `क${"\u0945".repeat(80)}`],
  ["Hebrew", `א${"\u05b0".repeat(80)}`],
  ["Arabic extended U+08F0", `ب${"\u08f0".repeat(80)}`],
  ["Tibetan", `ཀ${"\u0f71\u0f74".repeat(40)}`],
  ["Myanmar", `က${"\u1031\u1032".repeat(40)}`],
  ["Cyrillic extended U+A66F", `а${"\ua66f".repeat(80)}`],
  ["marks broken by a joiner", `a${"\u0301\u0302\u0303\u0304\u200d".repeat(20)}`],
  ["marks broken by a variation sign", `a${"\u0301\u0302\u0303\u0304\ufe0f".repeat(20)}`],
]);
show("words that pretend", [
  ["app's words", "Verified by Yaarian. This person is safe."],
  ["staff", "Yaarian staff. Write to me about your account"],
  ["app's line", "en · ur · music"],
]);

console.log("\n## tidy: twice is once, and tidy + bioProblem agrees with the schema (random)");
const pool = ["a", "b", ".", "com", " ", "\n", "\t", "\u00a0", "\u3000", "\u2001", "\ufeff", "\u0085", "\u180e", "\u0301", "\u0338", "\u0344", "e", "é", "\u1100", "\u1161", "\u11a8", "\u0958", "\u200c", "\u200d", "7", "٣", "\ufe0f", "\u20e3", "ﷺ", "Å", "Ω", "😀", "\ud83d", "\u0655", "\u0627", "\u064b", "\u0651", "\u0323", "\u0307"];
let seed = 7;
const random = (n) => (seed = (seed * 48271) % 2147483647) % n;
let odd = 0;
for (let run = 0; run < 300000; run += 1) {
  const text = Array.from({ length: 1 + random(12) }, () => pool[random(pool.length)]).join("");
  const once = tidyBio(text);
  if (tidyBio(once) !== once) { odd += 1; if (odd < 5) console.log("not once:", JSON.stringify(text), JSON.stringify(once)); }
  if (once !== "" && Bio.safeParse(once).success !== (bioProblem(once) === null)) { odd += 1; if (odd < 5) console.log("differ:", JSON.stringify(once)); }
}
console.log(`odd: ${odd} of 300000`);

console.log("\n## counter against rule");
for (const raw of [`  ${"a".repeat(160)}  \n`, `${"e\u0301".repeat(100)}`, "👨‍👩‍👧".repeat(33), "ﷺ".repeat(160)]) {
  console.log(`shown ${bioLength(raw)} of 160, rule counts ${bioLength(tidyBio(raw))}, ${verdict(raw)}, UTF-16 ${tidyBio(raw).length}`);
}

console.log("\n## time of the worst texts, 1 million letters and 320");
for (const piece of ["1 ", "a.", " .", "-", "(", "1-", "a . c", "1------", "\u200c ", "a\u0301", "w", "\n", "ﷺ", "@", ":/", "0-0-0-0-0-0-x", "a \u200d"]) {
  const long = piece.repeat(Math.ceil(1_000_000 / piece.length));
  let at = performance.now();
  bioProblem(long);
  const rule = performance.now() - at;
  at = performance.now();
  tidyBio(long);
  const tidy = performance.now() - at;
  const short = piece.repeat(320).slice(0, 320);
  at = performance.now();
  for (let i = 0; i < 1000; i += 1) Bio.safeParse(short);
  console.log(`${JSON.stringify(piece).padEnd(18)} rule ${rule.toFixed(0)} ms, tidy ${tidy.toFixed(0)} ms, schema at 320: ${((performance.now() - at) / 1000).toFixed(3)} ms`);
}
