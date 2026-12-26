import { load } from "./load.mjs";
const before = await load("52d340eb");
const now = await load("e91e625a");
const show = (one) => one ?? "ok";
const WAYS = `192.0.2.1
ip 192.0.2.1:8080
ip.192.0.2.1
Server.192.0.2.1
my ip…192.0.2.1
...192.0.2.1
192.0.2.1.
192.0.2.1...
192.0.2.1.home
(192.0.2.1)
x192.0.2.1x
192.0.2.1abc
１９２．０．２．１
192｡0｡2｡1
192․0․2․1
۱۹۲.۰.۲.۱
۱۹۲۔۰۔۲۔۱
१९२.०.२.१
192 . 0 . 2 . 1
192. 0. 2. 1
192[.]0[.]2[.]1
::ffff:192.0.2.1
64:ff9b::192.0.2.1
2001:db8::1
[2001:db8::1]:80
2001:db8::1/64
ip2001:db8::1
ip:2001:db8::1
my ip:2001:db8::1:
ip::2001:db8::1
ip: 2001:db8::1
2001:db8::1:ip
2001:db8::1:port
2001：db8：：1
٢٠٠١:db8::١
2001:db8:1:2:3:4:5:6
ip:2001:db8:1:2:3:4:5:6
face:2001:db8:1:2:3:4:5:6
test@[192.0.2.1]
test@(192.0.2.1)
test@ [example]
test@[ example]
0300₨123₨4567
0300₨1₨2₨3₨4₨5₨6₨7
0300৳123৳4567
0300₹123₹4567
0300﷼123﷼4567
0300 ₨ 123 ₨ 4567
0300●123●4567
0300⭐123⭐4567
0300•123•4567
0300➖123➖4567
0-3, 0-0, 1-2, 3-4, 5-6, 7-8
0-3. 0-0. 1-2. 3-4. 5-6. 7
0300, 1-2, 3-4, 5-6, 7
0300 12, 3-4, 5-6, 7-8
0300, 12-3, 4-5, 6-7
+92, 3-0, 0-1, 2-3, 4-5, 6-7
۰-۳، ۰-۰، ۱-۲، ۳-۴، ۵-۶، ۷-۸
0 - 3, 0 - 0, 1 - 2, 3 - 4, 5 - 6, 7 - 8
0-3 0-0 1-2 3-4 5-6 7-8
2019-23, 2024-56
2019-03, 2020-00, 2021-12, 2022-34
03.01.23, 4.5.67
0300, 1.2.34, 5.6.78
0300, 1.2.34, 567
5,551,200
923,001,234,500
0300 12000000
chai. com
Chai.Me
chai.fm
chai۔com
chai . com
chai .Me
chai.me
Chai.Me now
Follow Chai.Me now
Chai.In/abc
chai.mx
youtu.be/abc
Youtu.Be/abc
YouTu.Be/abc
Youtu.be/abc
Chai.Art/abc
instagram.com/B.Com
B.Com/abc
M.Com/chai
B.Com
I.Com.pk
B.Com:8080
B.Sc@home
B. Com/chai
x.B.Com
linktr.ee
chai.art/-abc
chai.art/~abc
chai.art/۱
chai.xn--p1ai
wa.me/923001234567
wa.me/abc`.split("\n");
for (const text of WAYS) console.log(`${show(before.bioProblem(text)).padEnd(8)} -> ${show(now.bioProblem(text)).padEnd(8)} ${text}`);

// Every sign of the classes that the file names, between the groups.
const pass = [];
let signs = 0;
for (let code = 0x21; code <= 0x1ffff; code += 1) {
  const sign = String.fromCodePoint(code);
  if (!/[\p{P}\p{Sm}\p{Sc}\p{Sk}\u2500-\u25ff\u2605\u2606]/u.test(sign)) continue;
  signs += 1;
  if (now.bioProblem(now.tidyBio(`0300${sign}123${sign}4567`)) === null) pass.push(code.toString(16));
}
console.log(`signs ${signs}, passing: ${pass.join(" ") || "none"}`);

// How many mobile numbers pass when they are written in pairs, before and now.
let [old, fresh] = [0, 0];
const TRIES = 20000;
for (let i = 0; i < TRIES; i += 1) {
  const digits = `03${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
  const text = digits.match(/../gu).map((two) => `${two[0]}-${two[1]}`).join(", ") + `, ${digits[10]}`;
  if (before.bioProblem(text) === null) old += 1;
  if (now.bioProblem(text) === null) fresh += 1;
}
console.log(`numbers in pairs that pass: before ${old}/${TRIES}, now ${fresh}/${TRIES}`);

// Time for 320 units.
const PIECES = ["1 ", "a.", " .", "-", "1", "1-", "1.", "1,", "1, ", "1:", "::", ":", "a:", "a1:", "g:", "1.1.", "25.", "255.", "B.Sc/", "B. ", "a. ", "a.a/", "2010-", "2010-11, ", "9-5, ",
  "1,000", "1,000,", "100000", "10", "$", "₨", "﷼", "\ufdfa", "●", "@[", "@", "a.in", "a.it ", "a.it!", "aa.it", "!", ".it!!", "𛛠", "\u{116da}", "\u{116d0}", "٠", "😀", "0:0:", "fe80:", "()", "1()", "12.05.90, "];
let worst = [0, ""];
for (const one of PIECES) for (const two of ["", ...PIECES]) for (const end of ["", "x", "!"]) {
  const text = ((one + two).repeat(320).slice(0, 319) + end);
  const start = performance.now();
  now.bioProblem(text);
  const first = performance.now() - start;
  if (first <= 2) continue;
  // Anything slow is measured again: the least of five.
  const again = Math.min(...Array.from({ length: 5 }, () => { const from = performance.now(); now.bioProblem(text); return performance.now() - from; }));
  if (again > worst[0]) worst = [again, one + "|" + two + "|" + end];
}
console.log(`slowest (least of five) ${worst[0].toFixed(2)} ms ${JSON.stringify(worst[1])}`);
