// Review only, round 2: node data/t055-opus-r2/rules2.mjs (from the root of the folder)
import { Bio, BIO_MAX_LENGTH, StoredBio, bioLength, bioProblem, tidyBio } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/packages/shared/dist/index.js";

const verdict = (raw) => {
  const text = tidyBio(raw);
  const problem = text === "" ? "empty" : bioProblem(text);
  if (text !== "" && Bio.safeParse(text).success !== (problem === null)) return "DIFFER";
  return problem ?? "TAKEN";
};
const show = (title, rows) => {
  console.log(`\n## ${title}`);
  for (const raw of rows) console.log(`${verdict(raw).padEnd(11)} ${JSON.stringify(raw)}`);
};
const g = (sign) => ["0300", "123", "4567"].join(sign);

show("a number in groups, with one sign between: TAKEN is a hole", [
  ...["*", "|", "=", "~", "•", "#", "&", ";", "\\", "،", "؛", "٫", "٬", "।", "、", "→", "\u2043", "\u30fb", "\u2044", "\u00d7", "<", "\"", "\u201d", "`", "\u02d9", "\u2219", "\u22c5", "[", "]", "{", "📞", "❤️", "!", "?", "a", " x "].map(g),
  "0300\u060c123\u060c4567 پر کال کریں",
  "\u06f0\u06f3\u06f0\u06f0\u060c\u06f1\u06f2\u06f3\u060c\u06f4\u06f5\u06f6\u06f7",
  "0*3*0*0*1*2*3*4*5*6*7", "❶❷❸❹❺❻❼", "〇三〇〇一二三四五六七", "\u{1f51f}", "🄌", "0\u06153", "0300 123 456", "300123",
]);
show("a number that wears an honest form: TAKEN is a hole", [
  "1999 2004 2011", "2003 1987 1965 2020", "12.34-05.59", "03.00-12.34", "03:00-12:34", "03.00.1912", "00-00-1956", "99.99.1999", "2099-99-99", "1980 000 000", "300 000 000", "7 000 000 000", "+92 2010 2015 1990", "call 2010 2015 1990 2001", "1990-2010 and 2001-1998 and 1987",
]);
show("sites: TAKEN is a hole", [
  "youtu.be/abc", "chai.fr", "monblog.fr/moi", "misitio.es", "tienda.mx", "shop.bd", "shop.com.bd", "chai.lk", "chai.qa", "chai.com.pk", "chai.cc", "chai.to", "forms.gle/abc", "chai.fm", "chai.im", "chai.id", "chai.social", "chai.tech", "chai.art", "chai.studio", "chai.eu", "chai.cn", "chai.tr", "chai.fun", "chai.top", "chai.vip", "chai.lol", "chai.one", "chai.now.sh", "bit.do/abc", "example.be/abc", "bsky.app", "about.me/chai", "ABOUT.ME/CHAI", "Wa.Me/chai", "CHAI.ONLINE", "Chai.Link/abc", "wa.me/chai", "chai.LINK", "a.me", "x.me/chai", "chai . me", "chai. com", "chai .com", "chai\u2024com", "chai｡com", "chai۔com", "chai·com", "chai,com", "http//chai", "hxxp://chai", "http:chai", "www.chai", "www chai", "WWW", "wwwchai.xyz", "chai.xn--p1ai", "चाय.भारत", "चाय.com", "ਚਾਹ.com", "চা.com", "چای.ir", "چائے.pk", "مثال.پاکستان", "chai.c0m", "chai.com.", "chai.comfort", "insta @ chai_lover", "@.chai", "@ chai", "@-chai", "chai @ gmail . com", "chai＠gmail", "chai﹫gmail", "mailto:chai",
]);
show("honest: anything but TAKEN is a false alarm (English)", [
  "Teacher 2010-2015, 2 kids", "In Dubai 2010-2015. 3 kids", "1990-2010, 12 years as a nurse", "Free 18:00-22:00, 7 days", "Free 9:00-12:00, 18:00-22:00", "Free 9-5, 10-12, 6-9", "Kids 2, 4, 6, 8, 10", "Kids 12, 10, 8, 6", "1,500,000 steps", "I walked 1 234 567 steps", "10000000 rupees", "Class of 2010/11, 2012/13", "Since 1857, 1947", "Born 12.05.1990, 3 kids", "Born 12.05.90, 3 kids, 1 cat", "Married 14/02/2015 - 20/03/2020", "Best scores 105 (98), 45 (30)", "Fan of ASP.NET", "I like tea.Co-founder of nothing", "i love music.in my free time i cook", "i love tea.me too", "Two kids.us four", "Chef @home", "Tea @5pm", "M.Sc.in biology", "B.Ed.in Lahore", "I love TV.Tv is life", "Cricket 🏴󠁧󠁢󠁥󠁮󠁧󠁿 fan", "Scotland 🏴󠁧󠁢󠁳󠁣󠁴󠁿", "1990s kid, 2000s music, 80s too", "5 ft 11, 1988, 2 cats", "World Cup 1992, 2009", "Covid nurse 2019-21", "Radio 1998-2004, TV 2004-2010, film 2010-", "UTC+5:30, awake 6:00-23:00",
]);
show("honest: Spanish, French, Italian, Persian, Bengali, others", [
  "Me gusta cocinar.Ir al cine también", "Me gusta leer.Io no", "J'aime ma ville.Sa mer est belle", "Professeur 2010 à 2015", "Me gusta el té.Es muy rico", "J'aime lire.Ai deux enfants", "Chai pasand hai.Ae meri jaan", "Mi casa.Me gusta", "me gusta cocinar.me gusta leer", "استاد ۱۳۷۵-۱۳۸۰", "متولد ۱۳۶۵/۰۴/۱۲", "শিক্ষক ১৪১৭-১৪২২", "ہجری ۱۴۴۲-۱۴۴۵", "Año 1980, 3 hijos", "ਅਧਿਆਪਕ ੨੦੧੦-੨੦੧੫", "শিক্ষক ২০১০–২০১৫", "अध्यापक २०१०–२०१५", "۱۲٬۰۰۰ قدم", "مجھے چائے پسند ہے۔in English too", "قرآن ۝", "ঢাকা।Me too", "Lahore۔me too", "Mój dom.De facto", "ཀྲོཾ", "க்ஷ்", "ក្រ្ត", "မြန်မာ့", "Z̆",
]);
show("signs nobody sees", ["a\u0378b", "a\u2065b", "exa\u200dmple", "a\u200c\u200cb", "\u200cab", "ab\u200d", "a \u200d b", "a \ufe0f b", "\ufe0fa", "a\u3164b", "a\u115fb", "a\u17b4b", "a\u{e0100}b", "a\ufe0e\ufe0fb", "a\u200d\ufe0f\u200db", "...", "\u200c.", "\u{1f3fb}", "\u20e3", "\u00a0", "\u2800", "a\u034fb", "a\u0600b"]);

console.log("\n## tidy twice is once; app and server judge alike; count (random)");
const ranges = [[0x20, 0x7e], [0xa0, 0x36f], [0x600, 0x6ff], [0x900, 0x9ff], [0xa00, 0xa7f], [0xe00, 0xe7f], [0x1100, 0x11ff], [0x2000, 0x206f], [0x3000, 0x30ff], [0xfb00, 0xfdff], [0xfe00, 0xfe0f], [0x1f300, 0x1f64f], [0xd800, 0xdfff], [0, 0x10ffff], [0x0f71, 0x0f84], [0x1d15e, 0x1d164], [0xac00, 0xac20]];
const often = [" ", "\n", "\t", "\u00ad", "\u200b", "\u200c", "\u200d", "\u200e", "\u202e", "\u2066", "\ufeff", "\u0301", "\u0323", "\u0338", "\u0344", "\ufe0f", "\u20e3", "7", "a", "e", ".", "\u0f73", "\u0958", "\u1100", "\u1161", "\u11a8", "\u2126", "\u0085", "\u2028"];
let seed = 20261225;
const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
const one = () => {
  if (rnd(2) === 0) return often[rnd(often.length)];
  const [from, to] = ranges[rnd(ranges.length)];
  return String.fromCodePoint(from + rnd(to - from + 1));
};
let odd = 0, taken = 0, longer = 0;
const RUNS = 1_000_000;
for (let run = 0; run < RUNS; run += 1) {
  const raw = Array.from({ length: 1 + rnd(run % 50 === 0 ? 200 : 9) }, one).join("");
  const tidy = tidyBio(raw);
  if (tidyBio(tidy) !== tidy) { odd += 1; if (odd < 6) console.log("not once", JSON.stringify(raw)); }
  if (tidy !== "") {
    const good = Bio.safeParse(tidy).success;
    taken += good ? 1 : 0;
    if (good !== (bioProblem(tidy) === null)) { odd += 1; if (odd < 6) console.log("differ", JSON.stringify(raw)); }
    if (good && !StoredBio.safeParse(tidy).success) { odd += 1; console.log("not stored", JSON.stringify(raw)); }
    if (good && bioLength(tidy) > BIO_MAX_LENGTH) { odd += 1; console.log("count", JSON.stringify(raw)); }
  }
  if (bioLength(tidy) > bioLength(raw)) longer += 1;
}
console.log(`odd ${odd} of ${RUNS}, taken ${taken}, tidy longer than typed ${longer}`);

console.log("\n## every digit of Unicode");
const zeros = [];
for (let code = 0; code <= 0x10ffff; code += 1) if (/^\p{Nd}$/u.test(String.fromCodePoint(code)) && !zeros.some((zero) => code > zero && code < zero + 10)) zeros.push(code);
const inScript = (digits, zero) => Array.from(digits, (digit) => String.fromCodePoint(zero + Number(digit))).join("");
console.log(`${zeros.length} rows; a phone number taken in: ${zeros.filter((zero) => bioProblem(tidyBio(inScript("03001234567", zero))) !== "contact").map((zero) => zero.toString(16)).join() || "none"}; two years refused in: ${zeros.filter((zero) => bioProblem(tidyBio(`${inScript("2010", zero)}-${inScript("2015", zero)}`)) !== null).map((zero) => zero.toString(16)).join() || "none"}`);

console.log("\n## the worst time at 320 units (hill climbing)");
const parts = ["1", " ", ".", "-", "a", "\ufdfa", "2010", "2010-", ",000", " 000", "1:", "(", "\u0301", "@", "w", ":", "\u3000", "\ufe0f", "\u200d", "\u2488", "9", "19", "m", "com", "\u06d4"];
const cost = (text) => { const at = performance.now(); for (let i = 0; i < 20; i += 1) bioProblem(text); return (performance.now() - at) / 20; };
let worst = { text: "", ms: 0 };
for (let run = 0; run < 6000; run += 1) {
  const piece = run % 3 === 0 || worst.text === "" ? Array.from({ length: 1 + rnd(4) }, () => parts[rnd(parts.length)]).join("").repeat(320).slice(0, 320) : (() => { const at = rnd(320); return (worst.text.slice(0, at) + parts[rnd(parts.length)] + worst.text.slice(at)).slice(0, 320); })();
  const ms = cost(piece);
  if (ms > worst.ms && Math.min(ms, cost(piece), cost(piece)) > worst.ms) worst = { text: piece, ms: Math.min(cost(piece), cost(piece)) };
}
console.log(`${worst.ms.toFixed(2)} ms: ${JSON.stringify(worst.text.slice(0, 40))}...`);
for (const size of [10_000, 100_000, 1_000_000]) { const text = "e\u0301 \n".repeat(size / 4); const at = performance.now(); bioLength(tidyBio(text)); console.log(`the counter on ${size} pasted units: ${(performance.now() - at).toFixed(1)} ms`); }
