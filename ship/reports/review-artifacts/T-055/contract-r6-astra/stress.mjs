import {bioProblem,tidyBio} from '../../projects/yaarian/packages/shared/dist/index.js'
let seed=20261226
function pick(n){seed=(seed*16807)%2147483647;return seed%n}
const pieces=['g','gg:','gggggg:',':a',':1',':1:',':abcde','1:20','::::','x','1,000',' , ', '!!!','(.','00',',','?',':',')','2010-','2:00-','/','ﷺ','㍿','㍻','a.In','Do/','Com.','B.Com/', '0-0, ','9.','9','१२','١','030','10,00,','10.10.10','1-1','.' ,'。','e\u0301','M.ME','\u1160','1٬000','123.','٫','----','ه','★','a','𖵭','１','@ ','2','🫖','\u200d','\u0300']
const some=n=>Array.from({length:n},()=>pieces[pick(pieces.length)]).join('')
const worst=[]
for(let i=0;i<300;i++)bioProblem('1'+some(3)+'1')
function run(s){
 const before=performance.now();bioProblem(s);const delta=performance.now()-before
 if(worst.length===8 && delta<=worst.at(-1)[0])return
 worst.push([delta,s]);worst.sort((a,b)=>b[0]-a[0]);worst.splice(8)
}
let count=0
for(const n of [40,80,160,320]){
 const start=performance.now()
 for(const p of pieces)for(const q of pieces)for(const [a,b] of [['1','1'],['aa.','/'],['','x']]){
  run(tidyBio(a+(p+q).repeat(n).slice(0,n-a.length-b.length)+b));count++
 }
 for(let i=0;i<6000;i++){let s=some(1+pick(6));run(tidyBio((some(2)+s.repeat(n)).slice(0,n-4)+some(2).slice(0,4)));count++}
 console.log(n,'batch ms',performance.now()-start)
}
console.log(count,'cases')
for(const [delta,s] of worst){
 const t=performance.now()
 for(let i=0;i<50;i++)bioProblem(s)
 console.log(s.length,delta,'ms, mean repeat ms',(performance.now()-t)/50,JSON.stringify(s.slice(0,48)))
}
for(const p of ['!', '1:gg', 'ﷺ','2019-','1,000','𖵭','9'])run(p.repeat(100000))

