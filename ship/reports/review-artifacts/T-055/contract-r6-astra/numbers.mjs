import {bioProblem as head} from '../../projects/yaarian/packages/shared/dist/index.js'
import {bioProblem as old} from './old.mjs'
import assert from 'node:assert/strict'
let seed=549
function random(n){seed=seed*48271%2147483647;return seed%n}
const digits=n=>Array.from({length:n},()=>random(10)).join('')
const pairs=s=>(s.match(/\d\d?/g)??[]).map(g=>g.split('').join('-'))
function cut(s,re,fmt){
 const a=s.match(re)
 if(!a)return null
 const text=[...pairs(s.slice(0,a.index)),fmt(a),...pairs(s.slice(a.index+a[0].length))].join(', ')
 assert.equal(s,text.replace(/\D/g,''))
 assert.equal(head(text),null,text)
 return text
}
// Years subsume sessions and full dates. One free piece always suffices through 12 digits.
for(const shape of [()=>String(6+random(4))+digits(9),()=>'03'+digits(9),()=>'923'+digits(9),()=>'05'+digits(8),()=>'5'+digits(8)]){
 let count=0,prior=0,thousands=0,newly=0,example='',n=50000
 for(let i=0;i<n;i++){
 const x=shape()
 const basic=pairs(x).join(', ')
 assert.equal(head(basic),x.length<10?null:'contact',basic)
 if(x.length<10){count++;continue}
 const y=cut(x,/(19|20)\d\d/,m=>m[0])
 const h=cut(x,/([01]?\d|2[0-4])([0-5][05])([01]?\d|2[0-4])([0-5][05])/,m=>m[1]+':'+m[2]+'-'+m[3]+':'+m[4])
 const t=cut(x,/[1-9]000/,m=>m[0][0]+',000')
 if(y||h){prior++;assert.equal(old(y||h),null)}
 if(t){thousands++;assert.equal(old(t),'contact');if(!y&&!h){newly++;example=t}}
 if(y||h||t)count++
 if(i<10000){
 for(const f of [x,x.slice(0,3)+' '+x.slice(3,6)+' '+x.slice(6),x.slice(0,4)+', '+x.slice(4,7)+', '+x.slice(7)]){
 if(head(f)===null && old(f)!==null) console.log('new standard pass',f)
 }
 }
 }
 console.log({length:shape().length,n,count,prior,thousands,newly,example})
}

