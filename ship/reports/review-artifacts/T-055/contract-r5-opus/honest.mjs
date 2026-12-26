// Honest sentences: the 258 of round 4 and mine, before (18fa131e) and now (52d340eb).
import { readFileSync } from "node:fs";
import { load } from "./load.mjs";
const before = await load("18fa131e");
const now = await load("52d340eb");
const OLD = readFileSync(new URL("../contract-r4-opus/honest.mjs", import.meta.url), "utf8").split("`")[1].split("\n");
const MINE = `Shop 10-13, 15-19, closed 24-12
Shop 9-13, 15-19, 7 days
Open 10:00-13:00, 15:00-19:00
Open 10:15-13:45, 15:15-19:45
Open 10:12-13:47, 15:03-19:58
Open 08.30-12.30, 13.30-17.30
Mon 9-5, Tue 10-6, Wed 9-5, Thu 10-6
Mon-Fri 9-17, Sat 10-14, Sun 12-16
Free 10-12, 14-16
Free 10-12, 14-16, 7 days
Gym 6-7, work 9-17, tea 17-18, books 21-22
Gym 6-7, 9-17, 17-18
Night shift 22-06, 22-06, 20-04
Free 18-20, 20-22, 2 kids
Work 09-17, free 18-22, 2 cats, 1 dog
Tennis 6-4, 6-7, 7-5
Tennis 6-4, 6-7, 7-6, 6-3
Tennis 6-4, 6-7, 7-6, 6-3, 7-5
Won 3-0, 3-1, 3-2, lost 0-3
Won 21-19, 21-18
Won 21-19, 18-21, 21-15
Badminton 21-15, 21-12, 2 cups
Volleyball 25-23, 25-20, 25-18
Cricket 2-1, 3-2, 4-1, 2-0
Quran 2:255, 2:285-286
Quran 2:255, 2:285-286, 3:8
Quran 94:5-6, 65:2-3, 2:286
Quran 2:153, 2:155, 2:286
Quran 13:28, 94:5, 3:139
John 3:16, 14:6, Psalm 23:1
Psalm 119:105, 121:1-2
Psalm 23, 27, 91, 121
Gita 2:47, 6:5, 18:66
Rev 21:4, Rom 8:28, 12:12
Born 12.05.90, wed 03.06.15, 2 kids
12.05.90, 03.06.15, 2 kids
12.05.90, 03.06.15
12/05/90, 24/7 mum
12.05.1990, 03.06.2015, 07.08.2018
12.05.1990, 9-5, 24/7, 2 kids
2010-2015, 2016-2020, 9-5, 24/7
Batch 2019-23, 9-5, 24/7, 3 kids
Rs 10,000, 20,000, 50,000
Tea 10, 20, 50 rupees
Ran 5,000, 10,000, 21,000 m
1,000,000, 2,000,000, 3,000,000
10,00,000, 5,000 today
1,00,000 steps, 7 days
1,00,00,000 dreams
2,50,000 steps
12,50,000 steps
1,25,000 steps
1,23,456 steps
1 500 000 steps
1.500.000 steps
1 000 000 steps, 3 kids
300000000 people speak it
4000000 steps
150000000 fans
Kids 3, 5, 8, 11
Kids 12, 10, 8, 5
Kids 15, 12, 10, 8
Kids (2010, 2012), cats (2)
5-10-15 min of tea
3-2-1 go
4-4-2, 3-5-2
12-hour days, 24/7, 365
Love 60s, 70s, 80s, 90s music
70s, 80s, 90s kid
70-80s, 90s
1960-70s music, 2 cats
Radio 98.6, 101.2, 107.4
FM 98.6, 101.2
Bus 12, 24, 36, 48
Room 12-14, floor 3
Runs 5k, 10k, 21k
Runs 5, 10, 21, 42 km
5 km: 22:15, 10 km: 46:30
22:15, 46:30, 1:42:10
IELTS 7.5, 8.0, 7.0
SAT 1450, GRE 320, 3.8 GPA
Chess: 1450, 1300, 2 clubs
1450/1300 chess
M.Com. student
M.COM, B.ED
i.com student
D.Com, 2 kids
B.Com/BBA student
B.Com(IT) student
B.Com.(Hons) student
B.Com-LLB student
B.Com, M.Com, CA
BCom/MCom
B.Sc.IT, 2019-23
B.Tech.IT and tea
Eat.Pray.Love
Run.Eat.Sleep.Repeat
Laugh.Live
Smile.Live.
Just.Live
Chai.Books.Blog
Mum.Nurse.UK
Teacher.Dad.IT
Pray.Work.Live. Repeat
Tea.Me.Books
Mum of 2::nurse
Note:: 2 kids, 1 cat
2::1 for us
Score 3::2
C++::fan
Ratio 3:2:1
Android 4.4.4.4
Section 7.1.2.3 fan
Pi is 3.14159
Pi is 3.14159265
کام ۹-۵، ۲۴/۷، ۲ بچے
کام ۱۰-۱۲، ۱۴-۱۶، ۱۸-۲۰
دکان ۱۰:۰۰-۱۳:۰۰، ۱۵:۰۰-۱۹:۰۰
سورۃ ۲:۲۵۵، ۲:۲۸۵-۲۸۶
البقرہ ۲:۲۵۵، ۲:۲۸۶
۱،۰۰،۰۰۰ قدم، ۷ دن
۱۲،۵۰،۰۰۰ قدم
پیدائش ۱۲.۰۵.۹۰، ۳ بچے
۲۰۱۹-۲۳، ۲۴/۷ چائے
काम ९-५, २४/७, २ बच्चे
दुकान १०-१३, १५-१९, ७ दिन
गीता २:४७, ६:५, १८:६६
२,५०,००० कदम
जन्म १२.०५.१९९०, ३ बच्चे
१२.०५.९०, ०३.०६.१५
दुकान १०:००-१३:००, १५:००-१९:००
العمل ٩-٥، ٢٤/٧، ٣ أطفال
متاح ١٠-١٢، ١٤-١٦
متاح ١٠-١٢، ١٤-١٦، ١٨-٢٠
البقرة ٢:٢٥٥، ٢:٢٨٥-٢٨٦
سورة ٢:٢٥٥، ٩٤:٥-٦
١٬٢٥٠٬٠٠٠ خطوة
١٢٬٥٠٠٬٠٠٠ خطوة
٢٥٠٠٠٠٠ خطوة
٢٠١٠-٢٠١٥، ٢٠١٦-٢٠٢٠، ٣ أطفال
من ١٠:٠٠ إلى ١٣:٠٠`.split("\n");
const show = (one) => (one ?? "ok").padEnd(10);
for (const [name, list] of [["round 4", OLD], ["mine", MINE]]) {
  const count = { refused: 0, worse: 0, better: 0 };
  console.log(`== ${name}`);
  for (const raw of list) {
    const text = now.tidyBio(raw);
    if (text !== raw) console.log("TIDIED", raw);
    const [a, b] = [before.bioProblem(text), now.bioProblem(text)];
    if (b !== null) count.refused += 1;
    if (a === null && b !== null) count.worse += 1;
    if (a !== null && b === null) count.better += 1;
    if (a !== b || (name === "mine" && b !== null)) console.log(`${show(a)}-> ${show(b)}${a === null ? "WORSE  " : "       "}${text}`);
  }
  console.log(`${list.length} sentences`, JSON.stringify(count));
}
