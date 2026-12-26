import {bioProblem,tidyBio} from "../../projects/yaarian/packages/shared/dist/index.js"
import assert from 'node:assert/strict'
let seed=42
const next=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n)
const zeros=[],signs=[]
for(let i=0;i<=0x10ffff;i++){
 const x=String.fromCodePoint(i)
 if(/[\p{P}\p{Sm}\p{Sc}\p{Sk}\u2500-\u25ff\u2605\u2606]/u.test(x))signs.push(x)
 if(/\p{Nd}/u.test(x)&&(!zeros.length||i-zeros.at(-1)>=10))zeros.push(i)
}
const trans=(s,z)=>s.replace(/\d/g,d=>String.fromCodePoint((z??zeros[next(zeros.length)])+Number(d)))
let tried=0
const check=s=>{assert.equal(bioProblem(tidyBio(s)),'contact',s);tried++}
for(const sign of signs){
 check(trans('91234'+sign+'56789'))
 check(trans('0-3, 4-5, 3-1, 2-9, 7'+sign+'8'))
}
for(const z of zeros)for(const dash of '-‐‑‒–—―')for(const sep of ',;:.!?()،؛۔।、。')check(trans(['9','8','7','6','5'].map(x=>x+dash+'1').join(sep+' '),z))
console.log(zeros.length,signs.length,tried)
const forms=['0:11-1:17','08:07-09:02','9-8','09-24','24/7','1/2/34','12.05.90','119:105','2:255-257','3:4','5,000','12 000','6.000','9,000,000','12,500,000','1,00,500','10,00,000','1250000','7','67','567','4567','34567','234567','1234567']
for(const a of forms)for(const b of forms)for(const c of ['',...forms]){
 const text=[a,b,c].filter(Boolean).join(', ')
 if(text.replace(/\D/g,'').length>=10)check(trans(text))
}
for(let i=0;i<20000;i++){
 let digits='9'+Array.from({length:9+next(4)},()=>next(10)).join('')
 check(trans(digits))
 check(trans(digits.split('').join(signs[next(signs.length)])))
 check(trans(digits.match(/..?/g).map(x=>x.split('').join('-')).join(', ')))
}
console.log('total refused',tried)
for(const s of ['2019-23, 2024-56','1:05-2:30, 5678','9870000000','1,000,000,000','9-8, 7-6, 5-4, 3-2, 1','9-8, 7-6, 5-4, 3-2, 1-0'])console.log(s,bioProblem(s))
