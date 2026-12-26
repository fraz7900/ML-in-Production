import {load} from './load.mjs'
const versions=await Promise.all(['43390d9d','18fa131e','52d340eb'].map(load))
const cases=`Free 6-7, 9-11, 14-17, 20-22
Usually online 08:30-10:00, 18:45-21:15
My shifts are 07:07-12:24, 15:15-20:55
Open 12-14, 19-21, 1-3 on weekends
I'm around 9.15-10.30, 16.10-18.50
Piano 09:20-11:00, 3 mornings
Studying 09-11, 13-15, 16-18
Best of five 6-3, 7-5, 6-7, 7-6
Lost 4-6, 7-6, 3-6
Won 11-9, 11-8, 13-11
Goals 3-1, 2-0, 1-1, 1-0, 4-1
Chess 1200, 1450 next
Lived in Lahore 2002 — 2007
Two degrees 2010 / 2013 / 2016
Batch 2004 to 2008
BA 2002—05, 2 years abroad
Wedding 04/08/15, 2 kids
First races 6/9/14, 7/9/15, 8/9/16
I love 31.12.99, 01.01.00
I sell prints for 2,000, 3,000, 5,000
Books under ₹1,000, 3,000 or 7,000
First 1,000,000, 2 years later
Read 2,500,000 words
Goal 50,00,500 steps
Psalm 119:105, 27:1
Psalms 23:1-6, 119:1-8
Romans 12:1-2, 8:28
Software v2.14.1, v3.0.0
I teach B.Com/M.Com classes
B.Tech/IT, M.Tech/CSE
M.Sc.AI
M.A.Ed in progress
My kids are 10, 12, 14, 16
میں ۸-۱۰، ۱۲-۲، ۵-۷ تک فارغ ہوں
میرا وقت ۰۸:۰۰-۱۲:۰۰، ۱۴:۳۰-۱۸:۰۰
ٹیوشن ۰۹-۱۱، ۱۳-۱۵، ۱۷-۱۹
میں نے ۲۰۱۲ — ۲۰۱۶ میں پڑھا
کالج ۰۸/۰۹/۱۲، ۰۱/۰۶/۱۶
اسکور ۶-۳، ۶-۴، ۷-۵
دوڑ ۱،۰۰۰، ۳،۰۰۰، ۵،۰۰۰ میٹر
میرا ہدف ۲۰،۰۰،۰۰۰ قدم
قرآن ۲:۲۵۵، ۳:۸
البقرہ ۲:۲۸۵-۲۸۶
مجھے ۱۹۹۹، ۲۰۰۴ اور ۲۰۱۰ کے گانے پسند ہیں
समय ८-१०, १२-२, ५-७
रोज़ ०९-११, १४-१६, १९-२१
मैं ०८:१५-१२:३०, १५:१५-१७:४५ पढ़ाती हूँ
बचपन १९९८ — २००५
कॉलेज २/७/१२, ४/६/१५
जीत २१-१८, १९-२१, २१-१७
मेरी पसंद ४-३-३, ३-५-२
किताबें ₹१,०००, ५,०००, १०,०००
इस साल १२,५०,००० कदम
गीता २:४७, १८:६६
गीता २.४७, १८.६६
وقت الدردشة ٨-١٠، ١٢-٢، ٧-٩
دروسي ٠٩-١١، ١٣-١٥، ١٧-١٩
أعمل ٠٧:٣٠-١١:٤٥، ١٥:٠٠-١٧:٠٠
تخرجت سنة ٢٠١٥، ٣ أطفال
ذكرياتي ٢٣/٥/١٠، ٢٥/٦/١٣
تنس ٦-٢، ٦-٤، ٦-٣
فزنا ٢١-١٤، ٢١-١٧
الأسعار ٢٬٠٠٠، ٣٬٠٠٠، ٧٬٠٠٠
هدفي ٢٬٥٠٠٬٠٠٠ خطوة
أحب سورة البقرة ٢:٢٥٥، ٢:٢٨٦
الشرح ٩٤:٥-٦، ٩٣:٣
ਸਮਾਂ ੮-੧੦, ੧੨-੨, ੫-੭
ਟੀਮ ਜਿੱਤੀ ੨੧-੧੮, ੨੧-੧੯
ਪੜ੍ਹਾਈ ੨੦੧੦ — ੨੦੧੪
੧੫,੦੦,੦੦੦ ਕਦਮ
ਜਨਮ ੧੨.੦੫.੯੧, ੨ ਬੱਚੇ
我有空的时间是9-11、14-16、19-21
我爱跑步，目标是1,500,000步
Disponible de 08:00-11:55, 16:05-20:45
Gané 6-4, 5-7, 6-2
Mis años favoritos 1991 — 2001 — 2011`.split('\n')
for(const prefix of ["Open ","My shifts: ","فارغ ","समय ","متاح ","ਸਮਾਂ "])
 for(const time of ["08:00-10:30","08:07-10:32","8-10","09-12","11.15–12.30"])
 for(const second of ["14:15-18:00","14:11-17:21","15-18"]) cases.push(prefix+time+", "+second)
let diff=0,refused=0
for(const text of cases){
 const [a,b,c]=versions.map(m=>m.bioProblem(m.tidyBio(text))??'ok')
 if(c!=='ok')refused++
 if(b==='ok'&&c!=='ok')diff++
 console.log(a,b,c,text)
}
console.log(cases.length,refused,diff)
