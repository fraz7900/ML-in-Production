// Links, addresses and numbers: what changed since 18fa131e, what still passes; the pairs of 231 in many signs and scripts; the time.
import { readFileSync } from "node:fs";
import { load } from "./load.mjs";
const first = await load("18fa131e");
const before = await load("52d340eb");
const now = await load("4967cfd0");
const OLD = readFileSync(new URL("../contract-r4-opus/ways.mjs", import.meta.url), "utf8").split("`")[1].split("\n");
const MINE = `4.192.0.2.1
v4.192.0.2.1
a1.192.0.2.1
ip4.192.0.2.1
1.192.0.2.1
192.0.2.1.5
192.0.2.300
192.0.2.1./chai
1, 192.0.2.1
2 192.0.2.1
no 2.192.0.2.1
(ip)192.0.2.1
Room 5: 192.0.2.1
fe80::1
fe80::a1b2:1
face::1
fd00::1
db8::2001
::1
2001::
2001:db8::
2606:4700:4700::1111
ip:fe80::1
dead:beef::1
a:b:c:d:e:f:a:b
Insta.Chai.Me
My.Chai.Club
My.Shop.Online
Www.Chai.Me
My.Shop.In
MY.CHAI.ME
Chai.Store.Me!
My Chai.Club
Go Chai.Store
insta.chai.me
Shop.Chai.Me/abc
B.Com/abc
M.Com/chai
D.Com/abc
I.Com/@chai
i.com
D.com
D.COM
I.COM
I. COM
x.I.Com
D.Com:8080
D.Com.
D.Com?a=1
D.Com@chai
@D.Com
chai@D.Com
chai@B.Com
http://D.Com
F.com
F.Com
P.Com
X.Com
X.COM
x. Com
B.net
B.Com.in
B.Com. in
B.Com .pk
chai.B.Com
chai B.Com
C.Com
0-3 , 0-0 , 1-2 , 3-4 , 5-6 , 7
0-3; 0-0; 1-2; 3-4; 5-6; 7
0-3! 0-0! 1-2! 3-4! 5-6! 7
(0-3) (0-0) (1-2) (3-4) (5-6) 7
0:3, 00:1, 2:3, 4:5, 6:7
3:0, 0:1, 2:3, 4:5, 6:7
92:300, 12:34, 56:7
92:30, 0:12, 34:56-7
3,000, 12,000, 34,000, 56,000, 7
03 000, 01 000, 02 000
0300 1234567
0300 123, 4567
24/7, 24/7, 24/7, 24/7
9-23, 0-0, 1:23, 4:56, 7
5.0.12, 3-4, 5-6, 7
50.12.34, 5-6, 7
5-0, 1-2, 3-4, 5-6, 7
971, 5-0, 1-2, 3-4, 5-6, 7
+971 5-0, 1-2, 3-4, 5-6, 7
1990, 0-3, 0-0, 1-2, 3-4, 5
1990 0300 2000 1234 2010 567
0300, 2000, 1234, 2010, 567
2003-00, 2012-34, 2056-7
2003-00, 2012-34, 2056-78
03:00-12:30, 45:67
03:00-12:35, 4-5, 6-7
1000000300, 1-2, 3-4
3001234567
300123456
30012345670000
3000000000
1230000000
1 000 000 000 000`.split("\n");
const show = (one) => (one ?? "ok").padEnd(10);
for (const [name, list] of [["round 4, changed or passing", OLD], ["mine", MINE]]) {
  console.log(`== ${name}: 43390d9d, 18fa131e, 52d340eb`);
  for (const text of list) {
    const [z, a, b] = [first, before, now].map((one) => one.bioProblem(one.tidyBio(text)));
    if (name === "mine" || a !== b || b === null) console.log(`${show(z)}${show(a)}${show(b)}${a === null && b !== null ? "stricter " : a !== null && b === null ? "LOOSER   " : "         "}${text}`);
  }
}

// The pairs of 231 with every dash and every sign between, in every script of digits.
const DASHES = ["-", "\u2010", "\u2011", "\u2012", "\u2013", "\u2014", "\u2015", ":", ".", "/", " - ", "\u2013 "];
const BETWEEN = [", ", ". ", "; ", "! ", "? ", ") ", " (", "\u060c ", "\u061b ", "\u06d4 ", "\u0964 ", "\u3001 ", "\u3002 ", " | ", " & ", " + ", " \u2605 ", " ", ",", "... ", " / ", ": "];
const zeros = [];
for (let code = 0; code <= 0x1ffff; code += 1) if (/^\p{Nd}$/u.test(String.fromCodePoint(code)) && first.bioProblem !== undefined && !/^\p{Nd}$/u.test(String.fromCodePoint(Math.max(code - 1, 0)))) zeros.push(code);
let [tried, passed] = [0, []];
for (const dash of DASHES) for (const sign of BETWEEN) for (let i = 0; i < 100; i += 1) {
  const digits = `03${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
  const text = now.tidyBio(`${digits.slice(0, 10).match(/../gu).map((two) => two.split("").join(dash)).join(sign)}${sign}${digits[10]}`);
  tried += 1;
  if (now.bioProblem(text) === null) passed.push(text);
}
console.log(`pairs, every dash and sign: ${passed.length}/${tried} pass`, passed.slice(0, 8));
[tried, passed] = [0, []];
for (const zero of zeros) for (let i = 0; i < 30; i += 1) {
  const digits = Array.from(`03${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`, (one) => String.fromCodePoint(zero + Number(one)));
  const text = now.tidyBio(`${[0, 2, 4, 6, 8].map((at) => `${digits[at]}-${digits[at + 1]}`).join(", ")}, ${digits[10]}`);
  tried += 1;
  if (now.bioProblem(text) === null) passed.push(text);
}
console.log(`pairs in ${zeros.length} rows of digits: ${passed.length}/${tried} pass`, passed.slice(0, 5));

// The time for 320 units.
const PIECES = ["1 ", "a.", "-", "1", "1-", "1.", "1,", "1, ", "1:", "::", ":", "a:", "g:", "1.1.", "255.", "B.Com ", "B. ", "a.a/", "2010-", "2010, ", "2010 ", "2010-11, ", "9-5, ", "10:30-11:30, ", "2:255-257, ", "1:1-1, ",
  "1,000", ",000", "1,00,000, ", "100000", "0", "12.05.90, ", "12.05.1990, ", "24/7, ", ", ", "...", "()", "1()", "!? ", "$", "\ufdfa", "\u25cf", "@[", "aa.it", "a.it!", "A.Me", "0:0:", "fe80:", "g::", ":g:", "\u{116da}", "\u060c "];
let worst = [0, ""];
let texts = 0;
for (const one of PIECES) for (const two of ["", ...PIECES]) for (const end of ["", "x", "!"]) {
  const text = (one + two).repeat(320).slice(0, 319) + end;
  texts += 1;
  const start = performance.now();
  now.bioProblem(text);
  if (performance.now() - start <= 1) continue;
  const again = Math.min(...Array.from({ length: 5 }, () => { const from = performance.now(); now.bioProblem(text); return performance.now() - from; }));
  if (again > worst[0]) worst = [again, `${one}|${two}|${end}`];
}
console.log(`${texts} long texts, slowest (least of five) ${worst[0].toFixed(2)} ms ${JSON.stringify(worst[1])}`);
