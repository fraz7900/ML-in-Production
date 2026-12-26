// Single texts at the base and at the head of the delta: what each point of the brief says, and what it costs.
import { load } from "./load.mjs";
const base = (await load("52d340eb")).bioProblem;
const head = (await load("4967cfd0")).bioProblem;
const GROUPS = {
  "246 hosts": ["m.me/name", "m.Me/name", "M.Me/name", "m.mE/name", "M.ME/name", "m.me", "M.Me", "see M.Me", "M.me/name", "T.Me/name", "T.me", "Forms.Gle/x", "Goo.Gl/x", "Bit.Do/x", "Tiny.Cc/x", "TinY.cC/x",
    "Chai.Im/x", "Wa.Me/92", "Fb.Me/x", "Ig.Me/x", "Youtu.Be/x", "Bit.Ly/x", "T.Co/x", "G.Co/x", "m。Me/name", "ｍ.Ｍe/name"],
  "246 other short links, capital ending": ["Is.Gd/x", "V.Gd/x", "Amzn.To/x", "Solo.To/x", "Rb.Gy/x", "Shorturl.At/x", "Spoti.Fi/x", "J.Mp/x", "Git.Io/x", "Lnkd.In/x", "G.Page/x", "S.Id/x", "U.Nu/x", "Tiny.One/x", "Wa.Link/x"],
  "the same, small ending": ["Is.gd/x", "Amzn.to/x", "Solo.to/x", "Rb.gy/x", "Shorturl.at/x", "J.mp/x", "IS.GD/x"],
  "honest texts near 246": ["I sleep at 11 p.m.Me and my cat", "Up at 5 a.m.Me time then tea", "Up at 5 a.m. Me time then tea", "It is who I'm.Me too", "Not a morning person, I can't.Me neither", "chai.Do/karo", "I love tea.Do/say what you like",
    "I love tea.Im/was a nurse", "music.In/out of work", "Love tea.CC/BY licence", "Tea.Do or not", "Room 12.Do/undo", "5 p.m.me"],
  "261 whole thousands": ["Rs 10,000, 20,000, 50,000", "1,000,000, 2,000,000, 3,000,000", "Won 10,000 and 20,000, 30,000", "Rs 10,000-20,000", "Rs 10,000 - 20,000, 50,000", "Rs 10,000/20,000", "۱۰،۰۰۰، ۲۰،۰۰۰، ۵۰،۰۰۰", "10 000, 20 000, 50 000", "10.000, 20.000, 50.000", "10,000; 20,000; 50,000"],
  "numbers written with whole thousands": ["032, 15,000, 123", "+92, 300,000, 123, 4", "0, 321,000, 456,000, 789,000", "+92, 321,000, 456,000, 789,000", "03, 2,000, 1,000, 4,000, 5,000, 6,000, 7,000, 8,000, 9,000",
    "WhatsApp 0, 321,000, 456,000, 78,000", "2003, 2021, 2045, 2067, 2089"],
  "round numbers": ["300000000", "3000000000", "9870000000", "987000000", "987 000 000 000", "9 870 000 000", "987,000,000,000", "030,000,000", "0300,000,000", "300.000.000.000", "987000000, 1", "98,76,54,300", "9,87,65,400", "98,76,54,32,100", "98 765 4000", "12 340 000", "12.340.000", "12,340,000", "12 340.000", "0,300,000"],
  "colons": ["10:30:::", "Up at 10:30:::", "Up at 10:30::", "Up at 10:30: tea", "Open 10:30:::22:30", "10:30::tea", "10:30:::tea", "5:::", "1:2:::", "3:1:::)", "Score 3:1::", "a:::b", "add:1:::"],
  "ipv6": ["facade:2001:db8::1", "12345:2001:db8::1", "2001:db8::1:facade", "ip:::1", "::1", "2600::", "ip::2600::1", "::ffff:c000:201", "2001:db8::port", "2001:db8:::port", "[2001:db8::1]:443", "ip:2001:db8::1:port:2", "2001:db8:0:0:0:0:2:1:port", "x:2001:db8:0:0:0:0:2:1:y"],
};
for (const [name, texts] of Object.entries(GROUPS)) {
  console.log(`\n${name}`);
  for (const text of texts) {
    const [a, b] = [base(text) ?? "ok", head(text) ?? "ok"];
    console.log(`  ${a === b ? "      " : "CHANGE"} ${a.padEnd(8)}${b.padEnd(8)}${JSON.stringify(text)}`);
  }
}
