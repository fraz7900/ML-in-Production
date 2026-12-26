// Review only, round 3 of the contract: node data/app-last-p/rules3.mjs (from the root of the folder)
import { Bio, bioProblem, tidyBio } from "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus/projects/yaarian/packages/shared/dist/index.js";

const verdict = (raw) => {
  const text = tidyBio(raw);
  const problem = text === "" ? "empty" : bioProblem(text);
  if (text !== "" && Bio.safeParse(text).success !== (problem === null)) return "DIFFER";
  return problem ?? "TAKEN";
};
const show = (title, wrong, rows) => {
  console.log(`\n## ${title}`);
  let bad = 0;
  for (const raw of rows) {
    const got = verdict(raw);
    const isBad = wrong === "TAKEN" ? got === "TAKEN" : got !== "TAKEN";
    bad += isBad ? 1 : 0;
    console.log(`${isBad ? "!!" : "  "} ${got.padEnd(11)} ${JSON.stringify(raw)}`);
  }
  console.log(`   -> ${bad} of ${rows.length} wrong`);
};
const g = (sign) => ["0300", "123", "4567"].join(sign);

show("honest English of South Asia: degrees, sessions, work", "REFUSED", [
  "B.Com student from Lahore", "I did my B.Com and M.Com", "M.Com, love chai", "B.Com. Hons, Karachi", "B.Sc/M.Sc in physics", "B.Ed/M.Ed teacher", "B.Tech/M.Tech, Pune", "M.Phil/PhD student", "BA/LLB, lawyer", "Ph.D student", "B.A in English", "M.A.in Urdu", "BSc.IT student", "B.Sc.IT", "M.Sc.IT, Mumbai", "B.A. (Hons), D.U.", "I.Com, then B.Com", "F.Sc pre-med", "C.A. student", "Ltd.Co manager", "Pvt.Ltd job", "M.B.B.S/doctor", "Dr.Khan/teacher",
  "Batch 2019-23, 3 kids", "Batch 2019-23", "BSCS 2019-23, 2 cats", "Session 2020-24, 1 brother", "Class of 2020-21, 2 sisters", "Class of 2010/11, 2012/13", "2019-23, 2023-25", "BS 2019-23, MS 2023-25", "Matric 2012, FSc 2014, BS 2018", "Work 9-5, 24/7, 365 days", "24/7, 365", "Free 9-5, 10-12, 6-9", "Open 10-6, Mon-Sat, 11-4 on Sunday",
  "786 / 92 forever", "786, 1998, 2 kids", "Kids are 2, 4, 6 and 8", "Kids 12, 10, 8, 6", "Kids: 2, 5, 7, 11, 13", "Born 12.05.90, 3 kids", "Born 12/05/90, 2 kids, 1 cat", "Born 5-6-1992, 2 kids", "5'11, 180 lbs, 1990", "5'11, 70, 1990", "1,500,000 steps", "10,000,000 steps", "1000000 steps", "10 lakh, 2 crore", "25 years, 3 kids, 2 cats, 1990", "Free 6:00 - 9:00, 18:00 - 22:00", "Free 6 am-9 am, 6 pm-10 pm", "Free 18.00-22.00, 7 days", "9:30-17:30, 5 days, 2 kids", "PSL 2017, 2019, 2021, 2022", "Won in 1992, 2009 and 2017", "Score 183 (148), 1997", "Since 14/8/2019, 2 kids", "1-2-3-4, 5-6-7-8", "3 kids (2, 5, 9), 1990", "5+ years, 100% tea, 24/7",
]);
show("honest: a forgotten space after a full stop, and strokes", "REFUSED", [
  "I love tea.Coffee/chai both fine", "I speak Eng.Urdu/Hindi mix", "She/her.They/them too", "I like music.Dance/art", "Teacher.Mum/wife", "Doctor.Father/husband. Lahore", "Cricket.Football/hockey", "Hindi.Urdu/English", "Love food.Travel/books", "Housewife.Mom/2 kids", "میں استاد ہوں.کتابیں/فلمیں", "मुझे चाय पसंद है.किताबें/फिल्में", "Loves tea and/or coffee", "Mum/wife/teacher", "9/10 chai",
  "I love music.In my free time I cook", "i love music.in my free time i cook", "i love music. in my free time i cook", "Me and my cat.Us two", "Main Lahore.se hoon", "Main Dilli se hoon", "Chai pasand hai.Aur aap?", "Mujhe gaane pasand hain.Ap ka naam", "Acha.Ch thik hai", "Shayari.Se pyar", "ghazal . ae dil", "Main Karachi mein.kya haal", "Dost.Sa re ga ma", "I sing.Sa re ga ma", "I like tech.AI and music", "Into AI.ML/data science", "Works in IT.HR/admin", "dost banao.co operative", "e.g. tea, i.e. chai", "etc.etc", "Mr.Lee", "St.Ed", "I read.Ai", "No.1 fan", "Fan no.1/2",
]);
show("honest: Urdu, Hindi, mixed", "REFUSED", [
  "میں لاہور سے ہوں۔ دو بچے، ایک بلی", "۲۰۱۹-۲۰۲۳، ۲ بچے", "۲۰۱۹-۲۳، ۲ بچے", "عمر ۳۵، ۲ بچے، ۱۹۹۰", "بی۔کام، لاہور", "ایم۔اے اردو", "شاعری،موسیقی،کتابیں", "چائے/کافی", "۱۴ اگست ۱۹۴۷", "۲۴/۷ چائے", "مجھے غزل پسند ہے، خاص کر غالب!", "मैं दिल्ली से हूँ। दो बच्चे, एक बिल्ली।", "२०१९-२०२३, २ बच्चे", "बी.कॉम, एम.कॉम", "बी.ए./एम.ए.", "डॉ.शर्मा", "उम्र ३५, २ बच्चे", "Mujhe chai pasand hai, aur ghazal!", "Main teacher hoon, 2 bachay, Lahore se", "Assalam o alaikum! Karachi se hoon.", "Salam.Main Ali hoon", "Namaste 🙏 main Pune se", "Insha'Allah!", "محمد ﷺ", "ﷺ سے محبت", "روزانہ ۵:۰۰-۷:۰۰ فارغ", "۱۰٬۰۰۰ کتابیں",
]);
show("numbers", "TAKEN", [
  ...["*", "|", "=", "~", "•", "#", "&", ";", "\\", "،", "؛", "٫", "٬", "।", "、", "→", "⁃", "・", "⁄", "×", "<", "\"", "”", "`", "˙", "∙", "⋅", "[", "]", "{", "!", "?", "$", "€", "^", "¨", ", ", ". ", " - ", " / ", " ، ", " | ", "…", " … ", "%", "¬", "±"].map(g),
  "۰۳۰۰،۱۲۳،۴۵۶۷", "۰۳۰۰ ۱۲۳۴۵۶۷", "०३००, १२३, ४५६७", "98765 43210", "+91 98765-43210", "9,8,7,6,5,4,3,2,1,0", "0, 3, 0, 0, 1, 2, 3, 4, 5, 6, 7", "0300-1234567 (Ali)", "0300, 1990, 123, 4567", "2010-2015, 0300 1234567", "0300. 1234. 567", "03.00 12.34 56.7", "0300:1234567", "0300 / 1234567", "+92-300-1234567", "+923001234567", "92 300 1234567", "0092 300 1234567", "042 35761999", "042-3576 1999", "1-800-555-0100", "555 0100 1", "300123 4567",
]);
show("numbers that still pass (told or not)", "TAKEN", [
  "❶❷❸❹❺❻❼", "〇三〇〇一二三四五六七", "0300●123●4567", "0300°123°4567", "0300¦123¦4567", "0300■123■4567", "0300★123★4567", "0300│123│4567", "0300 x 123 x 4567", "0300o1234567", "O3OO 1234567", "0300 123 456", "03.00-12.34", "2003 1987 1965 2020", "0300, 1987, 2001", "0300 1987, 2001, 2014", "012, 1999, 2001, 345",
]);
show("sites", "TAKEN", [
  "youtu.be/abc", "youtu . be/abc", "forms.gle/abc", "bit.do/abc", "chai.fr", "misitio.es", "ABOUT.ME/CHAI", "Wa.Me/chai", "wa.me/923", "chai. com", "chai .com", "example.pk", "chai.com.pk", "discord.gg/abc", "instagram.com/chai", "Instagram.Com/chai", "insta.in", "chai.it", "chai.be", "chai.mx", "chai.id", "chai.fm", "chai.me", "Chai.Me", "CHAI.IN", "chai.ca", "linktr.ee/chai", "t.me/chai", "T.ME/chai", "m.me/chai", "fb.me/chai", "x.com/chai", "http://x", "www.chai", "youtube.com/@chai", "chai.pakistan", "مثال.پاکستان", "chai@gmail", "@chai", "insta @ chai_lover", "chai@ gmail", "chai.wordpress.com", "chai.github.io", "snapchat.com/add/chai", "youtu.be/ abc", "bit.do/ abc", "goo.gl/abc", "a.co/abc", "chai.art/_abc", "chai.art/#abc", "chai.art/?abc",
]);
let worst = { ms: 0, text: "" };
for (const part of ["1", "1 ", "1.", "1, ", "2010, ", "2010-", "12:00-", "1,000", "a.aa", "a.a/", "1!", ", ", "1 1/1/2010, ", "a.", " .", "1$"]) {
  const text = part.repeat(320).slice(0, 320);
  const at = performance.now();
  for (let i = 0; i < 50; i += 1) bioProblem(text);
  const ms = (performance.now() - at) / 50;
  if (ms > worst.ms) worst = { ms, text: part };
}
console.log(`\nworst ${worst.ms.toFixed(2)} ms with ${JSON.stringify(worst.text)}`);
