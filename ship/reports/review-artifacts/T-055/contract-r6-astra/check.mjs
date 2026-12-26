// Run in data/contract-r6-astra after npm run build:shared
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {writeFileSync} from 'node:fs'
import * as cur from '../../projects/yaarian/packages/shared/dist/index.js'
// git show 52d340eb:projects/yaarian/packages/shared/src/bio.ts > old.ts
const src=readFileSync('old.ts','utf8')
writeFileSync('old.mjs',stripTypeScriptTypes(src.replace('"zod"','"../../projects/yaarian/node_modules/zod/index.js"')))
const old=await import('./old.mjs')
const log=(...a)=>console.log(...a)
const accepts=(bio)=>cur.ProfileUpdate.safeParse({languages:['en'],interests:[],bio}).success
function report(bio){
 log(JSON.stringify(bio),old.Bio.safeParse(bio).success,cur.Bio.safeParse(bio).success,accepts(bio),cur.StoredBio.safeParse(bio).success)
}
for(const rev of [old,cur]){
 for(let i=0;i<20;i++)rev.bioProblem('1:gg:gg:1')
 const before=performance.now()
 for(const n of [2,16,20,22])for(let i=0;i<3;i++)rev.bioProblem('1'+':gg'.repeat(n)+':1')
 log(rev===old?'old':'head', '12 calls', performance.now()-before)
}
log("text, old Bio, new Bio, new ProfileUpdate, new StoredBio")
for(const bio of ['m.Me/name','M.Me/name','m.mE/name','Forms.Gle/test','Goo.Gl/test','Bit.Do/test','Tiny.Cc/test','Tr.Im/test','tea.Do/try it','chai.Do/karo','Tennis.Im/Ex','I am.Me/myself','M.Me too','11:30::','11:30:::','10:30:::','10:30:::Tea','10:30::Tea','10:30:15','10:30::00','10:30:: Morning','Room 5:: tea','Dad::2 kids','Insta.Chai.Me','My.Shop.Online','Version 1.2.3.4','Free 10-12, 14-16, 18-20','0300°123°4567','2600::','::1','ip::2001:db8::1','2001:db8::1:port:ip','Into AI.ML/data science','@ name','My kids: 2, 5, 7, 11, 13','9870000000','9990000000','9870000001','9870000000, 1','030 000 000 000','300 010 0000','0300, 12,000, 34','0300, 123,000, 4','987,000, 1234','987 000 1234','987,000,1234','987, 654, 0000','987654, 3,000','98765, 43,000','98765, 43000','987654, 3000','987,000,000,000','987.000.000.000','987 000 000 000','98,76,54,300','98,76,54,300, 1','1,000,000,000 stars','Rs 10,000, 20,000, 50,000','Ran 5,000, 10,000, 21,000 m','1,000,000, 2,000,000, 3,000,000','1 500 000','1.500.000','1,00,00,000','12.05.90, 03.06.15','Tennis 6-4, 6-7, 7-6, 6-3, 7-5','Open 10:12-13:47, 15:03-19:58','03219242595','03-2, 1924, 2.5.95','0.30-2.40, 00928'])report(bio)
const cases=s=>s===''?['']:cases(s.slice(1)).flatMap(t=>[s[0].toUpperCase()+t,s[0]+t])
for(const host of ['m.me','t.me','forms.gle','goo.gl','bit.do','tiny.cc','tr.im']){
 let total=0,a=0,b=0
 for(const x of cases(host.replace('.','')))for(const tail of ['/name','/چائے','/茶','/Δ','/1','/abc','/','/ hello']){
 const i=host.indexOf('.'),bio=x.slice(0,i)+'.'+x.slice(i)+tail
 total++;a+=old.Bio.safeParse(bio).success;b+=accepts(bio)
 }
 log(host,total,'old pass',a,'head pass',b)
}
